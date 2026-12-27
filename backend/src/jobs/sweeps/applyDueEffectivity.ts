/**
 * Sweep: make document versions effective whose scheduled effective date has
 * come; the previous version is superseded and its controlled copies are
 * flagged for retrieval. Pure Prisma; runs on the worker's daily tick.
 */
import { applyDueEffectivity as run } from '../../modules/dms/dms-effectivity.service';

export const applyDueEffectivity = () => run();
