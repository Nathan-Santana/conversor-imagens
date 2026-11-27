// Lógica da página única: conversa com o servidor pelas rotas /api.
const $ = (id) => document.getElementById(id);

function mostrarMensagem(elemento, texto, tipo) {
  elemento.textContent = texto;
  elemento.className = 'mensagem' + (tipo ? ' ' + tipo : '');
}

async function chamarApi(url, opcoes = {}) {
  const resposta = await fetch(url, opcoes);
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || 'Erro inesperado.');
  return dados;
}

/* ---------- Conta (DynamoDB) ---------- */

function mostrarLogado(usuario) {
  $('conta-deslogado').classList.add('oculto');
  $('conta-logado').classList.remove('oculto');
  $('usuario-nome').textContent = usuario.nome;
  $('usuario-email').textContent = usuario.email;
  $('usuario-criado').textContent = usuario.criadoEm
    ? new Date(usuario.criadoEm).toLocaleString('pt-BR')
    : '—';
}

function mostrarDeslogado() {
  $('conta-logado').classList.add('oculto');
  $('conta-deslogado').classList.remove('oculto');
}

async function carregarUsuario() {
  try {
    mostrarLogado(await chamarApi('/api/me'));
  } catch {
    mostrarDeslogado();
  }
}

document.querySelectorAll('.aba').forEach((aba) => {
  aba.addEventListener('click', () => {
    document.querySelectorAll('.aba').forEach((a) => a.classList.toggle('ativa', a === aba));
    $('form-entrar').classList.toggle('oculto', aba.dataset.aba !== 'entrar');
    $('form-criar').classList.toggle('oculto', aba.dataset.aba !== 'criar');
    mostrarMensagem($('msg-conta'), '');
  });
});

function dadosDoFormulario(form) {
  return JSON.stringify(Object.fromEntries(new FormData(form)));
}

async function enviarConta(evento, url) {
  evento.preventDefault();
  const form = evento.target;
  const botao = form.querySelector('button');
  botao.disabled = true;
  try {
    await chamarApi(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: dadosDoFormulario(form),
    });
    form.reset();
    mostrarMensagem($('msg-conta'), '');
    // Busca os dados de novo no servidor, que lê do DynamoDB
    await carregarUsuario();
  } catch (erro) {
    mostrarMensagem($('msg-conta'), erro.message, 'erro');
  } finally {
    botao.disabled = false;
  }
}

$('form-entrar').addEventListener('submit', (e) => enviarConta(e, '/api/login'));
$('form-criar').addEventListener('submit', (e) => enviarConta(e, '/api/usuarios'));

$('botao-sair').addEventListener('click', async () => {
  await chamarApi('/api/logout', { method: 'POST' });
  mostrarDeslogado();
});

/* ---------- Upload (S3) ---------- */

$('campo-imagem').addEventListener('change', () => {
  const arquivo = $('campo-imagem').files[0];
  const previa = $('previa');
  if (!arquivo) {
    previa.classList.add('oculto');
    return;
  }
  $('nome-arquivo').textContent = arquivo.name;
  previa.src = URL.createObjectURL(arquivo);
  previa.classList.remove('oculto');
});

$('form-upload').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const form = evento.target;
  const botao = form.querySelector('button');
  botao.disabled = true;
  mostrarMensagem($('msg-upload'), 'Enviando...');
  try {
    await chamarApi('/api/imagens', { method: 'POST', body: new FormData(form) });
    mostrarMensagem($('msg-upload'), 'Imagem enviada para o S3.', 'ok');
    form.reset();
    $('previa').classList.add('oculto');
    $('nome-arquivo').textContent = 'Escolher imagem (JPG, PNG, GIF ou BMP, até 5 MB)';
    await carregarGaleria();
  } catch (erro) {
    mostrarMensagem($('msg-upload'), erro.message, 'erro');
  } finally {
    botao.disabled = false;
  }
});

/* ---------- Galeria, download e resultado da Lambda ---------- */

let temporizador;

function formatarTamanho(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function criarItem(imagem) {
  const chave = encodeURIComponent(imagem.chave);
  const urlOriginal = `/api/imagens/${chave}`;
  const urlProcessada = `/api/imagens/${chave}?versao=processada`;

  const item = document.createElement('li');
  item.className = 'item';

  const img = document.createElement('img');
  img.src = imagem.processada ? urlProcessada : urlOriginal;
  img.alt = imagem.nome;
  img.loading = 'lazy';

  const info = document.createElement('div');
  info.className = 'info';

  const nome = document.createElement('p');
  nome.className = 'nome';
  nome.textContent = imagem.nome;

  const detalhe = document.createElement('p');
  detalhe.className = 'detalhe';
  detalhe.textContent = `${formatarTamanho(imagem.tamanho)} · ${new Date(imagem.enviadaEm).toLocaleString('pt-BR')}`;

  const selo = document.createElement('span');
  selo.className = 'selo ' + (imagem.processada ? 'pronta' : 'pendente');
  selo.textContent = imagem.processada ? 'Processada pela Lambda' : 'Aguardando a Lambda...';

  const acoes = document.createElement('div');
  acoes.className = 'acoes';

  const baixarOriginal = document.createElement('a');
  baixarOriginal.href = urlOriginal + '?download=1';
  baixarOriginal.textContent = 'Baixar original';

  const baixarProcessada = document.createElement('a');
  baixarProcessada.href = urlProcessada + '&download=1';
  baixarProcessada.textContent = 'Baixar processada';
  if (!imagem.processada) baixarProcessada.classList.add('desabilitado');

  acoes.append(baixarOriginal, baixarProcessada);
  info.append(nome, detalhe, selo, acoes);
  item.append(img, info);
  return item;
}

async function carregarGaleria() {
  clearTimeout(temporizador);
  const galeria = $('galeria');
  try {
    const imagens = await chamarApi('/api/imagens');
    mostrarMensagem($('msg-galeria'), '');
    galeria.replaceChildren(...imagens.map(criarItem));
    if (imagens.length === 0) {
      const vazio = document.createElement('li');
      vazio.className = 'vazio';
      vazio.textContent = 'Nenhuma imagem no bucket ainda.';
      galeria.append(vazio);
    }
    // Enquanto a Lambda não terminar alguma imagem, consulta de novo a cada 3 segundos
    if (imagens.some((i) => !i.processada)) {
      temporizador = setTimeout(carregarGaleria, 3000);
    }
  } catch (erro) {
    mostrarMensagem($('msg-galeria'), erro.message, 'erro');
  }
}

$('botao-atualizar').addEventListener('click', carregarGaleria);

carregarUsuario();
carregarGaleria();
