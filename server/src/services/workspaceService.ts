import { diff, hash } from '../engine.js';
import {
  getHead,
  listBranches,
  listHistory,
  listVersions,
} from '../repositories/metadataRepository.js';
import { requireWorkspace, workspaceState } from './connectionService.js';
import { captureSnapshot } from './snapshotService.js';

export async function getWorkspace() {
  const { project } = requireWorkspace();
  const branch = workspaceState.activeBranch;
  const snapshot = await captureSnapshot();
  const head = await getHead(project.id, branch);
  const commits = await listHistory(project.id, branch);
  return {
    project,
    snapshot,
    commits,
    changes: head ? diff(head.snapshot, snapshot) : [],
    baseline: Boolean(head),
    versions: await listVersions(project.id),
    branch,
    branches: await listBranches(project.id),
    branchEnabled: workspaceState.demoWorkspace,
    dirty: head ? hash(head.snapshot) !== hash(snapshot) : true,
  };
}

export async function getVersions() {
  const { project } = requireWorkspace();
  return listVersions(project.id);
}
