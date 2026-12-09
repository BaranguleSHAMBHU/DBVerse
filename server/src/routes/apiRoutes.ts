import express from 'express';
import { metadataPool } from '../database/database.js';
import { connectDatabase, exclusive, workspaceState } from '../services/connectionService.js';
import { createCommit, compareVersions, verifyHistory } from '../services/commitService.js';
import { createBranch, switchBranch } from '../services/branchService.js';
import { getWorkspace, getVersions } from '../services/workspaceService.js';
import { getActivity, enableActivity } from '../services/auditService.js';
import { previewRecovery, applyRecovery } from '../services/recoveryService.js';
import { previewMerge, applyMerge, recordMerge } from '../services/mergeService.js';

export const apiRouter = express.Router();

type AsyncHandler = (request: express.Request, response: express.Response) => Promise<unknown>;

// Express 4 does not automatically forward rejected async handlers to error middleware.
function route(handler: AsyncHandler): express.RequestHandler {
  return (request, response, next) => {
    handler(request, response).catch(next);
  };
}

apiRouter.get(
  '/health',
  route(async (_request, response) => {
    await metadataPool.query('SELECT 1');
    response.json({ ok: true, project: workspaceState.project });
  })
);

apiRouter.post(
  '/connect',
  route(async (request, response) => {
    response.json(await exclusive(() => connectDatabase(request.body)));
  })
);

apiRouter.get(
  '/workspace',
  route(async (_request, response) => {
    response.json(await exclusive(getWorkspace));
  })
);

apiRouter.post(
  '/commits',
  route(async (request, response) => {
    response.json(await exclusive(() => createCommit(request.body)));
  })
);

apiRouter.get(
  '/compare',
  route(async (request, response) => {
    response.json(await exclusive(() => compareVersions(request.query.from, request.query.to)));
  })
);

apiRouter.post(
  '/branches',
  route(async (request, response) => {
    response.json(await exclusive(() => createBranch(request.body.name)));
  })
);

apiRouter.post(
  '/branches/switch',
  route(async (request, response) => {
    response.json(await exclusive(() => switchBranch(request.body.name)));
  })
);

apiRouter.get(
  '/versions',
  route(async (_request, response) => {
    response.json(await getVersions());
  })
);

apiRouter.get(
  '/integrity',
  route(async (_request, response) => {
    response.json(await exclusive(verifyHistory));
  })
);

apiRouter.get(
  '/activity',
  route(async (_request, response) => {
    response.json(await exclusive(getActivity));
  })
);

apiRouter.post(
  '/activity/enable',
  route(async (_request, response) => {
    response.json(await exclusive(enableActivity));
  })
);
apiRouter.post(
  '/recovery/preview',
  route(async (request, response) => {
    response.json(await exclusive(() => previewRecovery(request.body)));
  })
);

apiRouter.post(
  '/recovery/apply',
  route(async (request, response) => {
    response.json(await exclusive(() => applyRecovery(request.body)));
  })
);

apiRouter.post(
  '/merge/preview',
  route(async (request, response) => {
    response.json(await exclusive(() => previewMerge(request.body)));
  })
);

apiRouter.post(
  '/merge/apply',
  route(async (request, response) => {
    response.json(await exclusive(() => applyMerge(request.body)));
  })
);

apiRouter.post(
  '/merge/record',
  route(async (request, response) => {
    response.json(await exclusive(() => recordMerge(request.body)));
  })
);
