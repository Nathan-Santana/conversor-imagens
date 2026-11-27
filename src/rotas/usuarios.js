// Parte 2 da atividade: criação de contas e autenticação com dados no DynamoDB.
const express = require('express');
const bcrypt = require('bcryptjs');
const { PutCommand, GetCommand } = require('@aws-sdk/lib-dynamodb');
const { dynamo } = require('../aws');
const config = require('../config');

const router = express.Router();

const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Busca o usuário no DynamoDB pela chave primária (email)
async function buscarUsuario(email) {
  const resposta = await dynamo.send(
    new GetCommand({ TableName: config.tabelaUsuarios, Key: { email } })
  );
  return resposta.Item;
}

// POST /api/usuarios -> cria a conta
router.post('/usuarios', async (req, res) => {
  const nome = (req.body.nome || '').trim();
  const email = (req.body.email || '').trim().toLowerCase();
  const senha = req.body.senha || '';

  if (!nome) return res.status(400).json({ erro: 'Informe o nome.' });
  if (!EMAIL_VALIDO.test(email)) return res.status(400).json({ erro: 'E-mail inválido.' });
  if (senha.length < 6) {
    return res.status(400).json({ erro: 'A senha precisa ter pelo menos 6 caracteres.' });
  }

  try {
    // Nunca guardamos a senha em texto: só o hash gerado pelo bcrypt
    const senhaHash = await bcrypt.hash(senha, 10);
    await dynamo.send(
      new PutCommand({
        TableName: config.tabelaUsuarios,
        Item: { email, nome, senhaHash, criadoEm: new Date().toISOString() },
        // Impede sobrescrever uma conta que já existe com o mesmo e-mail
        ConditionExpression: 'attribute_not_exists(email)',
      })
    );
    req.session.email = email;
    res.status(201).json({ email, nome });
  } catch (e) {
    if (e.name === 'ConditionalCheckFailedException') {
      return res.status(409).json({ erro: 'Já existe uma conta com esse e-mail.' });
    }
    console.error('Erro ao criar conta:', e);
    res.status(500).json({ erro: 'Não foi possível salvar no DynamoDB. O setup foi executado?' });
  }
});

// POST /api/login -> recupera o usuário do DynamoDB e confere a senha
router.post('/login', async (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const senha = req.body.senha || '';

  try {
    const usuario = await buscarUsuario(email);
    const senhaConfere = usuario && (await bcrypt.compare(senha, usuario.senhaHash));
    if (!senhaConfere) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });

    req.session.email = usuario.email;
    res.json({ email: usuario.email, nome: usuario.nome });
  } catch (e) {
    console.error('Erro no login:', e);
    res.status(500).json({ erro: 'Não foi possível consultar o DynamoDB.' });
  }
});

// GET /api/me -> devolve os dados de quem está logado, lidos do DynamoDB
router.get('/me', async (req, res) => {
  if (!req.session.email) return res.status(401).json({ erro: 'Ninguém logado.' });
  try {
    const usuario = await buscarUsuario(req.session.email);
    if (!usuario) return res.status(401).json({ erro: 'Conta não encontrada.' });
    res.json({ email: usuario.email, nome: usuario.nome, criadoEm: usuario.criadoEm });
  } catch (e) {
    console.error('Erro ao ler usuário:', e);
    res.status(500).json({ erro: 'Não foi possível consultar o DynamoDB.' });
  }
});

// POST /api/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

module.exports = router;
