# Local development operations

## Environment verification

The project was checked on 12 December 2026: Node.js 24.16.0, npm 11.13.0 and Git 2.54.0 are installed. MongoDB server/shell and Docker are not installed on that host. No root .env or MONGODB_URI was present. Start a Mongo service or provide an approved URI before running the persistent app.

## MongoDB

For a local Docker-capable workstation, copy backend/.env.example to backend/.env, set a random AUTH_SECRET and unique bootstrap password, then start the local-only MongoDB replica set:

~~~powershell
docker compose -f compose.mongo.yaml up -d
~~~

The Mongo port is bound to loopback only. The replica-set init service advertises host.docker.internal so a Node process running on the Windows host can discover the replica-set member. Verify readiness with the API health endpoint after starting the server. The API detects transactions using the MongoDB hello response. Multi-document write paths return a safe 503 when the connected topology is standalone; they do not assume transactions work.

For a managed URI, configure MONGODB_URI in backend/.env using the provider's approved secret process. Do not paste credentials into chat or commit them. Confirm the deployment is a replica set/sharded cluster before exercising transaction-dependent onboarding and workflows.

## Install and run

~~~powershell
cd backend
Copy-Item .env.example .env
npm install
npm run db:indexes
npm run bootstrap
npm run dev
~~~

Set a unique bootstrap account and strong secret in backend/.env before running the bootstrap script. Bootstrap creates a platform administrator only; the initial tenant is created through the authenticated onboarding flow. It refuses to reset an existing account.

In a separate terminal:

~~~powershell
cd frontend
Copy-Item .env.example .env.local
npm install
npm run dev
~~~

Open http://127.0.0.1:3000. The API listens on http://127.0.0.1:4000. Do not use these development settings for production.

## Verification commands

~~~powershell
cd backend
npm test
npm run build
npm run lint
cd ..\frontend
npm run build
npm run lint
~~~

Backend integration tests use a single-node ephemeral MongoDB 7.0.14 replica set from mongodb-memory-server. The first run downloads the test binary. This pin avoids a newer Windows binary that could not launch without the host's missing Visual C++ runtime; it affects tests only, not the app's configured MongoDB URI. The frontend and API use the same database only when `MONGODB_URI` points to that service.

## Secrets and local data

Only example placeholders belong in tracked env files. Keep backend/.env and frontend/.env.local untracked. The local Mongo volume persists; do not delete it to fix test failures if it might contain data. Tests use an ephemeral in-memory replica set and do not target a developer database.
