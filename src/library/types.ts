import type { TabScore } from '../domain/score';
import type { SyncPoint } from '../domain/sync';
import type { DraftSettings, Hearing } from '../transcribe/types';

/** Everything undo covers. */
export interface Doc {
  score: TabScore;
  recordingSync: SyncPoint[];
  videoSync: SyncPoint[];
  draft?: DraftSettings;
}

export interface TabRecord {
  id: string;
  title: string;
  artist: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
  doc: Doc;
  audioId?: string;
  videoId?: string;
}

export interface AudioRecord {
  id: string;
  name: string;
  blob: Blob;
}

/** Large and rarely needed, so kept apart from the tab. Same id as the tab. */
export interface HearingRecord {
  id: string;
  hearing: Hearing;
  tempos: number[];
}

export interface VersionRecord {
  id?: number;
  tabId: string;
  savedAt: number;
  doc: Doc;
}
