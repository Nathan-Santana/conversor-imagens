FROM node:22-alpine

WORKDIR /app

# Dependências do app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Dependências da Lambda (instaladas aqui para o setup só empacotar)
COPY lambda/processar-imagem/package.json lambda/processar-imagem/
RUN cd lambda/processar-imagem && npm install --omit=dev --no-audit --no-fund

COPY . .

EXPOSE 3000

# Cria buckets, tabela, Lambda e gatilho no LocalStack e depois sobe o servidor
CMD ["sh", "-c", "npm run setup && npm start"]
