// Parte 1 da atividade: upload, listagem e download de imagens no S3.
const express = require('express');
const multer = require('multer');
const {
  PutObjectCommand,
  ListObjectsV2Command,
  GetObjectCommand,
} = require('@aws-sdk/client-s3');
const { s3 } = require('../aws');
const config = require('../config');

const router = express.Router();

// Formatos que a Lambda (biblioteca jimp) consegue processar
const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/gif', 'image/bmp'];

// O arquivo fica na memória só até ser enviado ao S3
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, arquivo, cb) => {
    if (TIPOS_ACEITOS.includes(arquivo.mimetype)) return cb(null, true);
    cb(new Error('Formato não aceito. Envie JPG, PNG, GIF ou BMP.'));
  },
});

// Lista todas as chaves de um bucket (o S3 devolve no máximo 1000 por página)
async function listarObjetos(bucket) {
  const objetos = [];
  let token;
  do {
    const resposta = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token })
    );
    objetos.push(...(resposta.Contents || []));
    token = resposta.IsTruncated ? resposta.NextContinuationToken : undefined;
  } while (token);
  return objetos;
}

// Deixa o nome seguro para usar como chave: sem acentos, espaços ou barras
function limparNome(nome) {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
}

// POST /api/imagens -> envia a imagem para o bucket de originais
router.post('/', (req, res) => {
  upload.single('imagem')(req, res, async (erro) => {
    if (erro) {
      const mensagem =
        erro.code === 'LIMIT_FILE_SIZE' ? 'A imagem passa de 5 MB.' : erro.message;
      return res.status(400).json({ erro: mensagem });
    }
    if (!req.file) return res.status(400).json({ erro: 'Nenhuma imagem enviada.' });

    const chave = `${Date.now()}-${limparNome(req.file.originalname)}`;
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: config.bucketOriginais,
          Key: chave,
          Body: req.file.buffer,
          ContentType: req.file.mimetype,
          // Guarda quem enviou, quando houver alguém logado
          Metadata: req.session.email ? { enviadopor: req.session.email } : undefined,
        })
      );
      res.status(201).json({ chave });
    } catch (e) {
      console.error('Erro no upload:', e);
      res.status(500).json({ erro: 'Não foi possível salvar no S3.' });
    }
  });
});

// GET /api/imagens -> lista as originais e indica quais já foram processadas pela Lambda
router.get('/', async (req, res) => {
  try {
    const [originais, processadas] = await Promise.all([
      listarObjetos(config.bucketOriginais),
      listarObjetos(config.bucketProcessadas),
    ]);
    const chavesProcessadas = new Set(processadas.map((o) => o.Key));

    const lista = originais
      .map((o) => ({
        chave: o.Key,
        nome: o.Key.replace(/^\d+-/, ''),
        tamanho: o.Size,
        enviadaEm: o.LastModified,
        processada: chavesProcessadas.has(o.Key),
      }))
      .sort((a, b) => new Date(b.enviadaEm) - new Date(a.enviadaEm));

    res.json(lista);
  } catch (e) {
    console.error('Erro ao listar:', e);
    res.status(500).json({ erro: 'Não foi possível listar o bucket. O setup foi executado?' });
  }
});

// GET /api/imagens/:chave?versao=original|processada&download=1
// Lê o objeto do S3 e repassa para o navegador
router.get('/:chave', async (req, res) => {
  const bucket =
    req.query.versao === 'processada' ? config.bucketProcessadas : config.bucketOriginais;
  try {
    const objeto = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: req.params.chave })
    );
    res.setHeader('Content-Type', objeto.ContentType || 'application/octet-stream');
    if (objeto.ContentLength) res.setHeader('Content-Length', objeto.ContentLength);

    if (req.query.download) {
      const prefixo = req.query.versao === 'processada' ? 'processada-' : '';
      const nome = prefixo + req.params.chave.replace(/^\d+-/, '');
      res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    }
    objeto.Body.pipe(res);
  } catch (e) {
    if (e.name === 'NoSuchKey') return res.status(404).json({ erro: 'Imagem não encontrada.' });
    console.error('Erro no download:', e);
    res.status(500).json({ erro: 'Não foi possível ler do S3.' });
  }
});

module.exports = router;
