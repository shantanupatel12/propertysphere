FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3
WORKDIR /app
COPY . .
RUN mkdir /data && chown node /data
USER node
ENV DB_FILE=/data/propertysphere.db
HEALTHCHECK CMD node -e "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/server.js"]
