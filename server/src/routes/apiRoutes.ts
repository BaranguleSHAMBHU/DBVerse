import express from 'express';
import { metadataPool } from '../database/database.js';
import { connectDatabase, withWorkspace, workspaceState } from '../services/connectionService.js';
import { createCommit, compareVersions, verifyHistory } from '../services/commitService.js';
import { createBranch, switchBranch } from '../services/branchService.js';
import { getWorkspace, getVersions } from '../services/workspaceService.js';
import { getActivity, enableActivity } from '../services/auditService.js';
import { previewRecovery, applyRecovery } from '../services/recoveryService.js';
import { previewMerge, applyMerge, recordMerge } from '../services/mergeService.js';
import { updateSampleProduct } from '../services/sampleService.js';
import { HttpError, sessionUser, type Account } from '../services/authService.js';
import { route, readSession } from './authRoutes.js';

export const apiRouter = express.Router();
// All workspace operations, including reads, require a valid account.
function protectedRoute(handler: (request: express.Request, user: Account) => Promise<unknown>) {
  return route(async (request, response) => {
    const user = await sessionUser(readSession(request));
    const data = await withWorkspace(user, () => handler(request, user));
    response.json(data);
  });
}
apiRouter.get(
  '/health',
  protectedRoute(async () => {
    await metadataPool.query('SELECT 1');
    return { ok: true, project: workspaceState.project };
  })
);
apiRouter.post(
  '/connect',
  protectedRoute((request) => connectDatabase(request.body))
);
apiRouter.get('/workspace', protectedRoute(getWorkspace));
apiRouter.post(
  '/commits',
  protectedRoute(async (request, user) => {
    if (request.body?.branch !== workspaceState.activeBranch)
      throw new HttpError(409, 'Active branch changed. Refresh before committing.');
    return createCommit({ message: request.body.message, author: `${user.name} (${user.id})` });
  })
);
apiRouter.get(
  '/compare',
  protectedRoute((request) => compareVersions(request.query.from, request.query.to))
);
apiRouter.post(
  '/branches',
  protectedRoute((request) => createBranch(request.body?.name))
);
apiRouter.post(
  '/branches/switch',
  protectedRoute((request) => switchBranch(request.body?.name))
);
apiRouter.get('/versions', protectedRoute(getVersions));
apiRouter.get('/integrity', protectedRoute(verifyHistory));
apiRouter.get('/activity', protectedRoute(getActivity));
apiRouter.post('/activity/enable', protectedRoute(enableActivity));
apiRouter.post(
  '/recovery/preview',
  protectedRoute((request) => previewRecovery(request.body))
);
apiRouter.post(
  '/recovery/apply',
  protectedRoute((request) => applyRecovery(request.body))
);
apiRouter.post(
  '/merge/preview',
  protectedRoute((request) => previewMerge(request.body))
);
apiRouter.post(
  '/merge/apply',
  protectedRoute((request) => applyMerge(request.body))
);
apiRouter.post(
  '/merge/record',
  protectedRoute((request, user) =>
    recordMerge({ ...request.body, author: `${user.name} (${user.id})` })
  )
);
apiRouter.post(
  '/sample/products/update',
  protectedRoute((request) => updateSampleProduct(request.body))
);
