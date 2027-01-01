import { randomUUID } from 'node:crypto';
import type { ModelProfile } from '../src/types/ai';

const MAX_SNAPSHOTS = 64;

function cloneProfile(profile: ModelProfile): ModelProfile {
  return {
    ...profile,
    extraHeaders: profile.extraHeaders ? { ...profile.extraHeaders } : undefined,
  };
}

/**
 * 运行中任务的模型配置快照存储。
 * 任务启动时创建快照，整个任务期间固定使用该快照；运行中修改配置只影响之后新启动的任务。
 */
export class ProfileSnapshotStore {
  private map = new Map<string, ModelProfile>();

  create(profile: ModelProfile): { snapshotId: string; profileName: string; model: string } {
    if (this.map.size >= MAX_SNAPSHOTS) {
      throw new Error('运行中的模型任务已达上限，请等待任务完成后重试。');
    }
    const snapshotId = `snap-${randomUUID()}`;
    this.map.set(snapshotId, cloneProfile(profile));
    return { snapshotId, profileName: profile.name, model: profile.model };
  }

  get(snapshotId: string): ModelProfile | null {
    const stored = this.map.get(snapshotId);
    return stored ? cloneProfile(stored) : null;
  }

  clear(): void {
    this.map.clear();
  }

  release(snapshotId: string): void {
    this.map.delete(snapshotId);
  }
}
