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
    const snapshotId = `snap-${randomUUID()}`;
    this.map.set(snapshotId, cloneProfile(profile));
    // 超过上限时按创建顺序淘汰最早的一条（FIFO）
    while (this.map.size > MAX_SNAPSHOTS) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
    return { snapshotId, profileName: profile.name, model: profile.model };
  }

  get(snapshotId: string): ModelProfile | null {
    const stored = this.map.get(snapshotId);
    return stored ? cloneProfile(stored) : null;
  }

  release(snapshotId: string): void {
    this.map.delete(snapshotId);
  }
}
