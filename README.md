# Galeria LocalStack

App web em JavaScript (Node.js + Express) com uma única página, que atende às três partes da atividade:

| Parte | Serviço | O que o app faz |
| --- | --- | --- |
| 1 | S3 | Upload de imagens para o bucket `imagens-originais`, listagem e download |
| 2 | DynamoDB | Criação de conta e login; os usuários ficam na tabela `Usuarios` (senha guardada como hash bcrypt) |
| 3 | Lambda | A função `processar-imagem` é acionada por cada upload no S3, reduz a imagem para 300 px de largura, converte para preto e branco e salva no bucket `imagens-processadas` |

## Pré-requisitos

- Docker e Docker Compose (o Docker Desktop já traz os dois)
- Uma conta gratuita no LocalStack e o token dela. Desde março de 2026 o LocalStack não inicia sem token. Crie a conta em <https://app.localstack.cloud> e gere o token em **Settings > Auth Tokens**.

Não é preciso instalar Node.js, AWS CLI nem `awslocal`: tudo roda em contêineres.

## Como rodar

```bash
# 1. Configurar o token
cp .env.example .env        # no Windows: copy .env.example .env
# edite o .env e cole o token

# 2. Subir tudo (LocalStack + app)
docker compose up -d --build

# 3. Acompanhar o setup (buckets, tabela, Lambda e gatilho)
docker compose logs -f app
```

Quando aparecer `App rodando em http://localhost:3000`, abra <http://localhost:3000>. Para sair dos logs, use Ctrl+C (os contêineres continuam rodando).

O contêiner do app roda o setup toda vez que inicia. Como o LocalStack gratuito não guarda os recursos quando reinicia, isso recria tudo automaticamente.

Para desligar: `docker compose down`.

### Rodando sem Docker para o app (opcional)

Com Node.js 20+ instalado, dá para subir só o LocalStack no Docker e o app direto na máquina:

```bash
docker compose up -d localstack
npm install
npm run setup
npm start
```

## Como funciona

```
Navegador ──HTTP──> Express (localhost:3000) ──SDK──> LocalStack (localhost:4566)
                                                        ├── S3: imagens-originais ──evento──> Lambda processar-imagem
                                                        │                                         │
                                                        ├── S3: imagens-processadas <──PutObject───┘
                                                        └── DynamoDB: Usuarios
```

- O navegador só conversa com o Express. O Express usa o AWS SDK v3 para falar com o S3 e o DynamoDB.
- O download passa pelo Express: ele lê o objeto do S3 e repassa ao navegador.
- O upload grava no bucket de originais. O S3 dispara a Lambda, que grava o resultado no bucket de processadas com a mesma chave. A página verifica a cada 3 segundos se a versão processada já existe.
- O gatilho fica só no bucket de originais. Se ficasse também no de processadas, cada resultado dispararia a Lambda de novo, num loop infinito.

### Rotas da API

| Método | Rota | Função |
| --- | --- | --- |
| `POST` | `/api/imagens` | Upload (campo `imagem`, JPG/PNG/GIF/BMP, até 5 MB) |
| `GET` | `/api/imagens` | Lista as imagens e indica quais já foram processadas |
| `GET` | `/api/imagens/:chave` | Mostra a imagem; `?versao=processada` pega a da Lambda; `&download=1` baixa |
| `POST` | `/api/usuarios` | Cria a conta (`nome`, `email`, `senha`) |
| `POST` | `/api/login` | Autentica (`email`, `senha`) |
| `GET` | `/api/me` | Dados de quem está logado, lidos do DynamoDB |
| `POST` | `/api/logout` | Encerra a sessão |

## Estrutura

```
├── docker-compose.yml          LocalStack (S3, DynamoDB, Lambda) e o app
├── Dockerfile                  Imagem do app: instala dependências, roda o setup e o servidor
├── scripts/setup.js            Cria buckets, tabela, Lambda e gatilho
├── src/
│   ├── server.js               Express, sessão e arquivos estáticos
│   ├── config.js               Nomes de buckets, tabela, endpoint
│   ├── aws.js                  Clientes do SDK apontando para o LocalStack
│   └── rotas/
│       ├── imagens.js          Parte 1: S3
│       └── usuarios.js         Parte 2: DynamoDB
├── public/                     A página única (HTML, CSS, JS)
└── lambda/processar-imagem/    Parte 3: código da Lambda (usa jimp, sem binários nativos)
```

## Conferindo pelo terminal (opcional)

Com o `awslocal` instalado, dá para mostrar na apresentação que os dados estão mesmo no LocalStack:

```bash
awslocal s3 ls s3://imagens-originais
awslocal s3 ls s3://imagens-processadas
awslocal dynamodb scan --table-name Usuarios
awslocal logs tail /aws/lambda/processar-imagem
```

Sem o `awslocal`, os logs da Lambda também aparecem em `docker logs localstack`.

## Problemas comuns

- **App não sobe ou setup falha**: veja `docker compose logs app`. Se o LocalStack não respondeu, confira o token no `.env` com `docker logs localstack`.
- **Mudou o código**: rode `docker compose up -d --build` para reconstruir a imagem do app.
- **Imagem fica em "Aguardando a Lambda..."**: veja os logs da Lambda. A primeira execução demora mais porque o LocalStack baixa a imagem do runtime Node.js.
- **Runtime não suportado**: rode o setup com outro runtime, por exemplo `LAMBDA_RUNTIME=nodejs20.x npm run setup`.
