// Configurações centrais do app. Todas podem ser trocadas por variáveis de ambiente.
module.exports = {
  porta: Number(process.env.PORT || 3000),

  // Endereço do LocalStack (todos os serviços respondem na mesma porta)
  endpoint: process.env.AWS_ENDPOINT || 'http://localhost:4566',
  regiao: process.env.AWS_REGION || 'us-east-1',

  // O LocalStack aceita qualquer credencial; "test" é o padrão da documentação
  credenciais: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
  },

  bucketOriginais: process.env.BUCKET_ORIGINAIS || 'imagens-originais',
  bucketProcessadas: process.env.BUCKET_PROCESSADAS || 'imagens-processadas',
  tabelaUsuarios: process.env.TABELA_USUARIOS || 'Usuarios',
  nomeLambda: process.env.NOME_LAMBDA || 'processar-imagem',

  segredoSessao: process.env.SEGREDO_SESSAO || 'troque-este-segredo',
};
