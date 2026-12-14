# NEXUS Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document under `/users/{userId}` and any subcollection beneath it is strictly private to the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. No user can read, list, create, update, or delete any document inside another user's `/users/{otherUserId}/...` tree.
3. Every subcollection document stores `ownerId == userId == request.auth.uid`, immutable after creation.
4. All `createdAt` and `updatedAt` timestamps must equal `request.time`.
5. Assistant messages under `/users/{userId}/conversations/{conversationId}/messages/{messageId}` require the parent conversation to exist and match `conversationId`.
6. Once a `DebateSession` reaches `status == "reviewed"`, its `topic`, `mode`, `transcript`, and `review` cannot be altered (only `savedToVault` and `updatedAt` may change).
7. Users cannot self-assign elevated roles on `/users/{userId}` (`role` must equal `"member"`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Read**: User A attempts `get(/users/userB/savedItems/item1)` -> `PERMISSION_DENIED`.
2. **Cross-User List**: User A attempts `list(/users/userB/tasks)` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A writes `/users/userA/tasks/t1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Privilege Escalation**: User A creates `/users/userA` with `role: "admin"` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User A creates `/users/userA/tasks/t1` with extra `isVerified: true` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: User A writes `/users/userA/tasks/invalid$id*with/spaces` or 500-char ID -> `PERMISSION_DENIED`.
7. **Unverified Email Bypass**: Authenticated caller with `email_verified: false` writes `/users/userA/tasks/t1` -> `PERMISSION_DENIED`.
8. **Timestamp Forgery**: User A writes `/users/userA/tasks/t1` with a backdated `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
9. **Orphaned Subcollection Message**: User A writes `/users/userA/conversations/nonexistent/messages/m1` -> `PERMISSION_DENIED`.
10. **Immutable Field Mutation**: User A updates `ownerId` or `createdAt` on `/users/userA/entrepreneurProjects/p1` -> `PERMISSION_DENIED`.
11. **Terminal State Violation**: User A overwrites `transcript` on a `DebateSession` where `status == "reviewed"` -> `PERMISSION_DENIED`.
12. **Array / Payload Exhaustion**: User A creates a `KnowledgeVaultItem` with 50 tags or a 200KB `title` -> `PERMISSION_DENIED`.
