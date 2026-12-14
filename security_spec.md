# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId` and `data.uid == request.auth.uid`. Listing `/users` is strictly denied.
2. A `CheckIn` document at `/users/{userId}/checkins/{checkinId}` cannot exist without a valid parent `/users/{userId}` document (enforced atomically via `existsAfter` on create) and must belong exclusively to `userId`.
3. `createdAt` and `updatedAt` timestamps must match `request.time`; `uid` and `createdAt` are immutable once written.
4. All numeric habit metrics (`age`, hours `0..24`, `dailyUnlocks >= 0`, `predictedScore 0..10`), enum fields, string sizes, and bounded `topDrivers` list (`<= 6`) are strictly validated in rules.
5. Check-ins are immutable once logged (only owner `create`, `get`, `list` with `resource.data.uid == request.auth.uid`, and `delete` are allowed).

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write**: Read `/users/u1/checkins` with `request.auth == null`.
2. **Unverified email**: Create `/users/u1` with `request.auth.token.email_verified == false`.
3. **Cross-user profile access**: User `u2` attempts `get` on `/users/u1`.
4. **Cross-user check-in list**: User `u2` attempts `list` on `/users/u1/checkins`.
5. **UID spoofing on create**: User `u1` creates `/users/u1/checkins/c1` with `uid: "u2"`.
6. **Shadow field injection**: User `u1` creates `/users/u1` with extra field `isAdmin: true`.
7. **Orphaned check-in**: User `u1` creates `/users/u1/checkins/c1` when `/users/u1` does not exist and is not created in the same batch.
8. **ID poisoning**: User `u1` writes to `/users/u1/checkins/../../../bad$id` or >128 chars.
9. **Client timestamp forgery**: User `u1` creates `/users/u1/checkins/c1` with a past `createdAt` timestamp instead of `request.time`.
10. **Immutable field tampering**: User `u1` updates `/users/u1` changing `uid` or `createdAt`.
11. **Out-of-range / type poisoning**: User `u1` creates a check-in with `predictedScore: 99`, `sleepHoursPerNight: -5`, or `note` > 280 chars.
12. **Unbounded array abuse**: User `u1` creates a check-in with 20 items in `topDrivers` or non-string array element.
