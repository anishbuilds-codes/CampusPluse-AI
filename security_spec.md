# CampusPulse AI Security Specification

## 1. Data Invariants
1. **Role Integrity**: Public registration in `/users/{userId}` can only create `role: "student"`. Only an administrator (`isAdmin()`) may assign `"admin"` or `"management"` via `/staffRoles/{userId}` or update a user's `role`.
2. **User PII Protection**: `/users/{userId}` contains `email` and is strictly readable only by `isOwner(userId)` or `isAdmin()`. Blanket `isSignedIn()` reads or cross-student queries on `/users` are forbidden.
3. **Complaint Ownership & Initial State**: A complaint created by a student must set `studentId == request.auth.uid`, `status == "Submitted"`, `imageUrl` either empty or starting with `https://` (with `imageStoragePath` scoped under `complaints/{uid}/{complaintId}/`), `confirmedPriority == suggestedPriority`, `createdAt == request.time`, and `updatedAt == request.time`.
4. **Student vs. Admin Update Isolation**: Students can only read complaints where `studentId == request.auth.uid` and may only update `description`, `location`, and `updatedAt` while the complaint is neither `Resolved` nor `Rejected`. Only administrators (`isAdmin()`) can change `status`, `resolutionNotes`, `assignedDepartment`, `confirmedPriority` (while `suggestedPriority` stays preserved), `assignedTechnician`, or `targetSla`.
5. **Terminal State Locking**: Once a complaint reaches `status == "Resolved"` or `"Rejected"`, students cannot edit it; only administrators (`isAdmin()`) can reopen or modify closed complaints.
6. **Management Analytics Read Access**: Authenticated users with `management` role in `/staffRoles/{uid}` (or bootstrapped admin) can `get` and `list` `/complaints` for campus-wide analytics without gaining write privileges over `/users` or `/staffRoles`.
7. **PII-Free Duplicate Detection Index**: `/complaintIndex/{complaintId}` stores only non-PII summary fields (`complaintId`, `title`, `descriptionSnippet`, `category`, `location`, `building`, `status`, `isPublicIndex`, `createdAt`) tied to an existing complaint owned by `request.auth.uid`.
8. **Department Permission Scoping**: `/departments/{departmentId}` stores `departmentId`, `departmentName`, and `assignedAdminIds`. Only verified staff (`isStaff()`) can read `/departments`, and only administrators (`isAdmin()`) can create/update/delete department assignments. When a complaint's department has a matching `/departments/{slug}` document with non-empty `assignedAdminIds`, non-owner admins must be listed in `assignedAdminIds` to manage that complaint.
9. **Owner-Isolated Notifications**: `/notifications/{notificationId}` stores `notificationId`, `userId`, `message`, `read`, and `createdAt`. Users can list/get only their own notifications (`resource.data.userId == request.auth.uid`) and may update ONLY the `read` boolean flag on their own notifications. Students cannot forge notifications targeting other users.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `create` on `/complaints/CP-9001` (Missing auth).
2. Unverified email user `create` on `/complaints/CP-9001` (`email_verified == false`).
3. Student self-escalation `create` on `/users/uid1` with `role: "admin"`.
4. Student `update` on `/users/uid1` changing `role` from `"student"` to `"management"`.
5. Cross-user PII read `get` on `/users/uid2` by `uid1` (Non-owner, non-admin).
6. Shadow field injection (`isVerified: true`) on `/complaints/CP-9002`.
7. Identity spoofing `create` on `/complaints/CP-9003` with `studentId: "other-uid"`.
8. State shortcutting `create` on `/complaints/CP-9004` with `status: "Resolved"`.
9. Client timestamp forgery on `/complaints/CP-9005` (`createdAt` != `request.time`).
10. Document ID poisoning (`a`.repeat(200) or `bad$id!`) on `/complaints/{id}`.
11. Student updating `assignedDepartment`, `confirmedPriority`, or `status` on `/complaints/CP-2048`.
12. Student updating a terminal `Resolved` complaint (`Terminal State` bypass) or modifying `/departments` or another user's `/notifications`.
