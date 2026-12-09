# Website cleanup preview

Do not merge or deploy before the owner reviews the screenshots and approves.
This branch changes Ask AI suggestions and wording, centralizes attribution on
Terms, and prepares an off-by-default switch to the Google Play listing. The
current Android link, Android page and signed-in Family Trip are unchanged.

Public /admin returning 404 and a temporary preview admin password are blocked
from this branch. The existing account-to-admin shortcut issues host-only
sign-in cookies; successful sign-in for the owner and named team admins on the
dedicated host must be verified before restricting the current public path.
Do not widen cookie scope or reuse a production password. Any test password
must be independently generated and isolated to a disposable preview, with no
production accounts, databases, keys or traveler data.
