FROM node:22-bookworm-slim
WORKDIR /job
COPY review/resolve.mjs review/git-blobs.json ./
COPY server/src/migrations/ ./server/src/migrations/
COPY scripts/intelligence/preprod-v50.mjs ./scripts/intelligence/preprod-v50.mjs
# Additional detached-copy logic from #267, pinned at f67e79e. Only the import path of the guard changes.
COPY review/guard-quota-v50.ts review/offline-quota-v50.ts ./server/src/migrations/
COPY review/*.mjs ./review/
RUN --network=none node -e 'const fs=require("node:fs"); for (const {file,blob} of require("./git-blobs.json").files){const b=fs.readFileSync(file);require("node:assert/strict").equal(require("node:crypto").createHash("sha1").update("blob "+b.length+String.fromCharCode(0)).update(b).digest("hex"),blob)};fs.writeFileSync("package.json",JSON.stringify({type:"module",private:true}))'
RUN --network=none node --no-warnings --experimental-transform-types --import ./resolve.mjs --test --test-reporter=tap review/fixtures.mjs
ENTRYPOINT ["node","--no-warnings","--experimental-transform-types","--import","./resolve.mjs","./review/job.mjs"]
