const path = require('path');
const express = require('express');
const session = require('express-session');
const config = require('./config');
const rotasImagens = require('./rotas/imagens');
const rotasUsuarios = require('./rotas/usuarios');

const app = express();

app.use(express.json());

// Sessão guardada na memória do servidor: basta para a atividade
app.use(
  session({
    secret: config.segredoSessao,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 8 },
  })
);

// A página única e seus arquivos
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/imagens', rotasImagens);
app.use('/api', rotasUsuarios);

app.listen(config.porta, () => {
  console.log(`App rodando em http://localhost:${config.porta}`);
  console.log(`LocalStack em ${config.endpoint}`);
});
