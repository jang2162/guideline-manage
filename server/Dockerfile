# 지침 서버 이미지. Komodo 가 저장소를 clone 해 이 파일로 빌드한다(compose.yaml 의 pull_policy: build).
# 서버 코드는 묶지 않는다. TypeScript 파일은 Node 가 타입을 지우고 바로 돌린다.

# 웹 화면(server/ui)을 묶는다. 묶은 결과에 React 까지 들어 있어 실행 이미지에 화면의 의존성은 없다.
FROM node:24-slim AS ui
WORKDIR /app
RUN corepack enable
# 의존성이 그대로면 설치를 다시 하지 않게 목록부터 복사한다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY server/ui/package.json ./server/ui/
RUN pnpm install --frozen-lockfile --filter guideline-server-ui
COPY cli/src ./cli/src
COPY server/static ./server/static
COPY server/ui ./server/ui
RUN pnpm --filter guideline-server-ui build

# 서버가 돌 때 쓰는 의존성만 설치한다.
FROM node:24-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY server/package.json ./server/
RUN pnpm install --frozen-lockfile --prod --filter guideline-server

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production GUIDELINE_DATA_DIR=/data PORT=3000
COPY --from=deps /app ./
COPY cli/src ./cli/src
COPY locales ./locales
COPY server/bin ./server/bin
COPY server/src ./server/src
COPY server/static ./server/static
COPY --from=ui /app/server/ui/dist ./server/ui/dist
# `docker compose exec server guideline-server …` 로 부른다. 첫 설정의 안내와 화면에 이 명령이 나온다.
RUN ln -s /app/server/bin/guideline-server.js /usr/local/bin/guideline-server
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
# DB 까지 본다. 프록시 가운데는 healthy 가 된 뒤에야 보내는 것이 있어 자주 묻는다.
HEALTHCHECK --interval=5s --timeout=5s --start-period=60s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:3000/ready').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["node", "server/bin/guideline-server.js"]
CMD ["serve"]
