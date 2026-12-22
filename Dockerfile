# One-command setup: the console and every CLI command, with Chromium already installed.
#   docker compose up --build        then open http://127.0.0.1:4173
#   docker compose run --rm agentforge npx tsx src/cli.ts demo
# The image matches the Playwright version in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vitest.config.ts ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY test ./test
COPY fixtures ./fixtures
ENV AGENTFORGE_HOST=0.0.0.0
EXPOSE 4173
CMD ["npx", "tsx", "src/cli.ts", "serve", "--port", "4173"]
