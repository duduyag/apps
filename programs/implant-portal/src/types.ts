import type { Timestamp } from 'firebase/firestore';

export type Role = 'admin' | 'clinicManager' | 'clinicUser';

export interface UserProfile {
  uid: string;
  role: Role;
  clinicId: string | null;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  inviteId?: string;
  disabled?: boolean;
  createdAt?: Timestamp;
}

export interface Clinic {
  id: string;
  name: string;
  contactEmail?: string;
  contactPhone?: string;
  createdAt?: Timestamp;
}

export interface Invite {
  id: string;
  clinicId: string;
  clinicName: string;
  role: 'clinicManager' | 'clinicUser';
  active: boolean;
  expiresAt: Timestamp;
  createdBy: string;
  createdAt?: Timestamp;
}

export type CaseStatus =
  | 'new'
  | 'received'
  | 'waiting_info'
  | 'in_planning'
  | 'plan_ready'
  | 'changes_requested'
  | 'approved';

export type Jaw = 'upper' | 'lower' | 'both';

export interface Case {
  id: string;
  clinicId: string;
  clinicName: string;
  patientFirstName: string;
  patientLastName: string;
  jaw: Jaw;
  sites: number[];
  urgent: boolean;
  note: string;
  status: CaseStatus;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  adminUnread: boolean;
  clinicUnread: boolean;
  imagingLink?: string;
}

export interface CaseFile {
  id: string;
  name: string;
  path: string;
  size: number;
  contentType: string;
  kind: 'upload' | 'plan';
  status: 'uploading' | 'done' | 'failed';
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: Timestamp;
}

export type MessageType = 'message' | 'plan' | 'request_info' | 'info_added' | 'approved' | 'changes_requested' | 'status';

export interface Message {
  id: string;
  type: MessageType;
  text: string;
  authorUid: string;
  authorName: string;
  authorIsAdmin: boolean;
  attachments: string[]; // CaseFile ids
  createdAt: Timestamp;
}
