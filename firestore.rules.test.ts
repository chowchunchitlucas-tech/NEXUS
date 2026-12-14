/**
 * NEXUS Firestore Security Rules Verification Suite (Phase 0 TDD)
 * Verifies the "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 * Intended for execution against the Firebase Local Emulator Suite (@firebase/rules-unit-testing).
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Cross-user read blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'get',
    path: 'users/userB/savedItems/item1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Cross-user list blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'list',
    path: 'users/userB/tasks',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity spoofing on create blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/tasks/t1',
    payload: { ownerId: 'userB', title: 'Spoofed', category: 'Work', priority: 'high', completed: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Privilege escalation on user profile blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA',
    payload: { uid: 'userA', displayName: 'User A', email: 'a@example.com', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Shadow / ghost field injection blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/tasks/t2',
    payload: { ownerId: 'userA', title: 'Task', category: 'Work', priority: 'medium', completed: false, isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'ID poisoning blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/tasks/bad$id',
    payload: { ownerId: 'userA', title: 'Task', category: 'Work', priority: 'low', completed: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Unverified email blocked',
    actorUid: 'userA',
    emailVerified: false,
    operation: 'create',
    path: 'users/userA/tasks/t3',
    payload: { ownerId: 'userA', title: 'Task', category: 'Work', priority: 'low', completed: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Backdated timestamp forgery blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/tasks/t4',
    payload: { ownerId: 'userA', title: 'Task', category: 'Work', priority: 'low', completed: false, createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Orphaned message without parent conversation blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/conversations/missingConv/messages/m1',
    payload: { ownerId: 'userA', conversationId: 'missingConv', role: 'user', content: 'Hello' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Immutable ownerId mutation blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/entrepreneurProjects/p1',
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Terminal debate state modification blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/debates/d1',
    payload: { transcript: 'Tampered transcript' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Payload exhaustion (oversized tags array) blocked',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/savedItems/s1',
    payload: { ownerId: 'userA', title: 'Note', itemType: 'note', collection: 'General', tags: Array(25).fill('tag'), content: 'Body', pinned: false },
    expected: 'PERMISSION_DENIED',
  },
];
