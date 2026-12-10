# Security Summary

**Reviewed Files**: 22 (client pages, services, components, Express server, Firestore & Storage rules, configuration files)
**Issues Resolved in Pre-Deployment Audit**: 3 (mobile header contrast fix, orphaned mock dataset removal, API 404 boundary) + 5 prior audit hardening fixes retained

### Pre-Deployment Audit Findings & Fixes
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Mobile Header Contrast | `src/pages/ComplaintDetailsPage.tsx` | 224–238 | The ticket ID and back link in the mobile dark-navy top header used dark/low-contrast text (`text-navy` on `bg-navy`), making the ticket ID unreadable on viewports below `1024px`. | Low (UI) | Fixed | Applied responsive contrast (`text-blue-200 lg:text-electric` and `bg-white/10 lg:bg-slate-100 text-white lg:text-navy`). |
| Orphaned Mock Dataset | `src/data/demoData.ts`, `src/services/firestoreService.ts` | —; 77 | An unused legacy file (`src/data/demoData.ts`) and an unused image constant remained in the repository even though all production workflows run exclusively on Cloud Firestore. | Low (Hygiene) | Fixed | Deleted `src/data/demoData.ts` and removed the unused constant in `firestoreService.ts`. |
| Production API Boundary | `server.ts` | 2441–2444 | Unknown `/api/*` paths in production mode fell through to the wildcard SPA handler and returned HTML instead of a JSON 404. | Low | Fixed | Added `app.all('/api/*', ...)` returning HTTP 404 JSON before the static/SPA fallback. |

### Prior Hardening Fixes Retained
| Area | File | Line | Summary | Status |
|---|---|---|---|---|
| Department Slug Guard in Rules | `firestore.rules` | 62–72 | Short-circuits empty department slugs (`deptId.size() == 0`) before `/departments/$(deptId)` lookups. | Fixed |
| Department-Scoped Admin UI & Handlers | `src/pages/AdminDashboard.tsx`, `src/pages/ComplaintDetailsPage.tsx` | 278–296; 133–150 | Enforces `/departments` `assignedAdminIds` scoping on duplicate re-checks and official resolution notes to match `firestore.rules`. | Fixed |
| Bootstrapped Admin Profile Role Sync | `src/services/firestoreService.ts` | 289–302 | Syncs `users/{uid}.role` to `admin` when the verified bootstrapped owner signs in over an older profile. | Fixed |
| Notification Write Precondition | `server.ts` | 962–981 | Enforces create-only semantics (`currentDocument: { exists: false }`) on batch notification writes inside `/api/admin/assign-role`. | Fixed |

### External Deployment Checklist (Manual Verification)
| Item | Status | Notes |
|---|---|---|
| `GEMINI_API_KEY` Secret | Verified Live | `/api/health` reports `"geminiConfigured": true`; key stays strictly in `process.env.GEMINI_API_KEY` on the server. |
| Firebase Storage (Starter Tier) | Handled Gracefully | `/api/storage/status` reports `available: false`; complaint submission, AI triage, duplicate checks, and Firestore persistence operate cleanly in text-only mode without requiring billing upgrades. |
| Firebase Console Rules & Auth | Confirm Before Submission | Verify `firestore.rules` is deployed to project `polished-timing-cdrm3`, Email/Password and Google sign-in providers are enabled, and the deployed production domain is added under **Authentication > Settings > Authorized domains**. |

### Dependency Check (`bun audit`)
- **Result**: `bun audit` reports 2 transitive advisories inside `@grpc/grpc-js` (`firebase > @firebase/firestore-compat > @firebase/firestore > @grpc/grpc-js` and `firebase-admin > @google-cloud/firestore > google-gax > @grpc/grpc-js`; 1 high, 1 low).
- **Assessment**: Neither the browser Firestore WebChannel client nor the server REST integration in `server.ts` invokes `@grpc/grpc-js`.

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `src/lib/firebase.ts`, `.gitignore` | Gemini calls run solely through authenticated `/api/ai/*` routes reading `process.env.GEMINI_API_KEY`; `.env*` (except `.env.example`) is ignored by git; client config holds only public Firebase client identifiers. |
| Authentication & Role Verification | `server.ts`, `src/components/FirebaseProvider.tsx`, `src/App.tsx` | All protected API routes verify Firebase ID tokens via `adminAuth.verifyIdToken()`, require verified emails for privileged actions, and resolve roles from `staffRoles/{uid}` or `BOOTSTRAP_ADMIN_EMAIL`. Unauthenticated users cannot access any portal. |
| Public Signup Least Privilege | `firestore.rules`, `src/services/firestoreService.ts` | Public `/users/{uid}` creation is strictly locked to `role == 'student'`, and role escalation on client updates is blocked (`incoming().role == existing().role`). |
| Student Data Isolation | `firestore.rules`, `src/services/firestoreService.ts` | Complaints and timeline history restrict reads to the owning student (`studentId == request.auth.uid`) or verified staff, and students cannot alter status, priority, department, or resolution notes. |
| Server-Side Role Assignment | `server.ts` | `POST /api/admin/assign-role` verifies an authenticated verified administrator, validates target UID and role, prevents demoting the permanent owner, and atomically writes `staffRoles/{uid}`, `users/{uid}`, and `notifications/{id}`. |
| AI Guardrails & PII Minimization | `server.ts` | Gemini prompts delimit untrusted input, enforce strict schema normalization, scrub student PII before duplicate screening and management insights, compute exact totals in server code before Gemini interpretation, and handle empty datasets cleanly. |
