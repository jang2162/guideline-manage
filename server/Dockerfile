# 지침 서버 이미지. Komodo 가 저장소를 clone 해 이 파일로 빌드한다(compose.yaml 의 pull_policy: build).

# 웹 화면(server/ui)을 묶는다. npm 에서 내려받는 것은 이 단계뿐이고, 묶은 결과에 React 까지 들어 있어 실행 이미지에는 node_modules 가 없다.
FROM node:24-slim AS ui
WORKDIR /app
RUN corepack enable
# 의존성이 그대로면 설치를 다시 하지 않게 목록부터 복사한다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/ui/package.json ./server/ui/
RUN pnpm install --frozen-lockfile --filter guideline-server-ui
COPY cli/src ./cli/src
COPY server/static ./server/static
COPY server/ui ./server/ui
RUN pnpm --filter guideline-server-ui build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package.json ./
COPY cli/src ./cli/src
COPY locales ./locales
COPY server/bin ./server/bin
COPY server/src ./server/src
COPY server/static ./server/static
COPY --from=ui /app/server/ui/dist ./server/ui/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/bin/guideline-server.js"]
