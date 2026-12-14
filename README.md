# ApplyEmail

**AI-powered company discovery and professional outreach intelligence.**

## Implemented now

ApplyEmail includes a React + TypeScript client styled with Tailwind CSS and an
Express + TypeScript API. Accounts use Google or LinkedIn OpenID Connect or
passwordless email verification. Signed-in users can upload a PDF or DOCX
resume, review and correct its extracted profile, save default research
preferences, review their prompt and structured filters before a search, choose
an AI model, and search public sources for matching companies. Results include
source links, fit explanations, and available team/location details. Research
history, resume profiles, preferences, and account data are stored in PostgreSQL
with Prisma.

Resume analysis extracts a compact profile, including skills, roles, projects,
and concrete achievements. Company research uses this profile directly rather
than requiring a vector database or embedding calls. The LangChain research
agent uses Tavily web search across company, startup-directory, and job-board
queries, then asks the selected model for at least 10 evidence-backed
companies. The first model choices are OpenAI GPT-4.1 mini and Google Gemini 2.5
Flash. Configure `OPENAI_API_KEY` and/or `GEMINI_API_KEY` to show the
corresponding chat models; `GOOGLE_GENERATIVE_AI_API_KEY` remains a
compatibility fallback. Model calls and live web search require server-side API
keys; keys are never sent to the browser.
Company results are limited to evidence returned by web search, but should be
checked by the user before acting on them.
Hiring signals come from public search snippets: a listing signal must be
checked at its source because it may be stale. If no listing is found, the
result says so without claiming the company is not hiring; users can still
decide to contact it directly. Search aims for at least 10 companies, but
returns fewer rather than inventing companies when evidence or strict filters
do not support the target.
Team size is a preference by default: companies with unknown size are not
excluded unless a maximum team-size filter is explicitly set. When a size,
industry, location, or remote-work filter is set, matching results must meet
that filter based on the returned company details.

Research results are deduplicated against a per-user company database using
normalized website domains and company-name aliases. Repeated matches are marked
as seen, and each lead can be tracked as new, watching, contacted, or dismissed.
Company discovery and the searchable, filterable company database live on
separate pages. Research results are saved automatically; repeated companies
update the existing row rather than creating duplicate entries. The discovery
page guides users through resume, search review, and results; results are shown
inline with source links. Research attempts are saved in PostgreSQL before the
AI search starts, so failed and interrupted runs remain visible in the recent
searches list. The history list fetches lightweight summaries; full result
evidence is loaded only when a search is opened. Redis is reserved for
ephemeral OTP/rate-limit data and background email jobs rather than durable
search history.

The Prisma migrations must be applied before starting a fresh or updated
database. In particular, the research-preferences migration adds the saved
defaults used by the workspace.

## Planned, not yet available

The local, git-ignored `plan.md` describes the intended product, not a list of
features already shipped. This README is the shareable project status. The
current implementation does **not** yet find professional contacts, generate
or send outreach messages, connect email accounts, synchronize replies,
schedule follow-ups, or monitor companies. It also does not yet interpret arbitrary
natural-language prompts into an independently generated specification;
users review and set the structured filters themselves. Do not rely on these
capabilities until they are explicitly implemented and documented here.

Email sign-in uses a one-time code sent through SMTP; successful sign-ins queue
a security notification. Expiring codes and rate limits use Redis, and email
delivery uses a BullMQ worker. Sessions remain in PostgreSQL. API input is
validated with Zod.

The client uses a small feature-oriented structure: `pages/` holds full
screens, `components/` holds reusable UI, `lib/` contains API helpers, and
`types/` contains shared client types. The homepage, company preview, cards,
navigation, and settings are kept separate rather than combined in `App.tsx`.

### Run locally

1. Install Node.js 20+ and run `npm install` from the repository root.
2. Start local Redis with `npm run redis:up` or
   `docker compose up -d applyemail-redis`. BullMQ uses this Redis instance for
   email jobs, while OTP challenges and rate-limit counters use expiring Redis
   keys; OTP resend throttling is also enforced there. The worker runs with the
   API, so no separate BullMQ container is needed. Stop Redis with
   `npm run redis:down`.
3. Create a PostgreSQL database named `applyemail`.
4. Copy `server/.env.example` to `server/.env`, set `DATABASE_URL` and a
   random `SESSION_SECRET` of at least 32 characters. Add
   `OPENAI_API_KEY` and/or `GEMINI_API_KEY` for resume analysis. Add
   `TAVILY_API_KEY` to enable company web search. Add the Google
   and LinkedIn OAuth credentials if you want those sign-in options. Google
   sign-in (`GOOGLE_CLIENT_ID`) is separate from the Gemini model key. Create
   model keys from [OpenAI Platform](https://platform.openai.com/api-keys) and
   [Google AI Studio](https://aistudio.google.com/apikey); put them only in
   `server/.env` and restart the API. The workspace only lists providers whose
   key is configured.
5. Register these provider callback URLs:
   - Google: `http://localhost:4000/api/v1/auth/google/callback`
   - LinkedIn: `http://localhost:4000/api/v1/auth/linkedin/callback`
6. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
   `SMTP_PASSWORD`, and `SMTP_FROM` with your mail provider's settings
   (`SMTP_PASS` is also accepted). SMTP is required for email verification and
   login notification emails. For providers that use an account password, use
   an app-specific password where available; never commit `server/.env`.
7. Apply the checked-in database migrations with
   `cd server && npx prisma migrate deploy`, then return to the repository root
   and run `npm run dev`.

The client is available at `http://localhost:5173`; the API health check is
`http://localhost:4000/api/v1/health`. OAuth providers must be configured
before those provider options can be used. In production, serve the client and
API over HTTPS and configure the API's `CLIENT_URL`, `API_URL`, and
`DATABASE_URL` accordingly.

For the free-tier AWS EC2 deployment (nginx + PM2 + Let's Encrypt + GitHub
Actions), follow **[DEPLOYMENT.md](DEPLOYMENT.md)**. The short version:
`deploy/setup-ec2.sh` bootstraps the instance, `.github/workflows/deploy.yml`
ships every push to `main`, and `.github/workflows/ci.yml` gates typecheck,
build, dependency, and secret scans.

The public landing page keeps product information separate from authentication.
Use `/signup` to create an account with a name and verified email, or `/login`
to sign in with a verified email. Both screens also offer Google and LinkedIn.
After signing in, use `/workspace` to upload a resume and run company research;
`/settings` manages account details.

ApplyEmail currently helps people discover companies worth researching and
understand why those companies may be relevant to their experience. Contact
discovery and outreach management are planned extensions.

It is not simply a bulk cold-email sender, a job board, or a resume
builder. It is a research-first workspace for finding professional
opportunities---even when a company has not published a vacancy.

## Product direction

A user provides an existing resume, reviews their saved search defaults, and
describes the kinds of companies they want to reach. ApplyEmail researches
matching companies, gathers evidence about them, and presents an explainable
shortlist. Additional capabilities below are product direction unless listed
under "Implemented now."

For each company, the user can understand:

-   What the company does and which industry it operates in.
-   Where it is based and what work arrangements it supports, when this
    information is available.
-   Its approximate size and relevant team or technology signals, when
    supported by sources.
-   Whether a relevant vacancy was found, no vacancy was found, or
    hiring status is unknown.
-   Why the company may be relevant to the user's experience and goals.
-   Which founders, technical leaders, recruiters, or other contacts may
    be appropriate to approach.
-   Which sources support the information and when it was last checked.

The user can then review contacts, prepare a personalized message,
approve it, and manage the resulting conversation and follow-up.

## Product principles

1.  **Research before outreach.** Understand the company and the
    recipient before suggesting a message.
2.  **Evidence over guesses.** Important claims should have source URLs,
    retrieval dates, and clear verification states.
3.  **Human control.** The user reviews contacts and messages and
    explicitly approves sending.
4.  **Hiring is not a requirement.** A company can be a relevant
    outreach opportunity even without a published job opening.
5.  **Persistent work history.** Previously researched companies,
    sources, contacts, messages, and follow-ups remain organized.
6.  **Clear uncertainty.** Distinguish verified, partially verified,
    conflicting, stale, and unknown information.
7.  **Respectful outreach.** Avoid fabricated personalization,
    misleading claims, spam-like behavior, and unwanted repeat contact.

## Main user journey

1.  **Add a resume.** The user uploads an existing resume. ApplyEmail
    extracts relevant experience, skills, projects, and technologies
    into structured information that can be reviewed and corrected.
2.  **Describe the search.** The user writes a natural-language request,
    for example:\
    *"Find early-stage healthcare and AI companies in the USA with small
    teams. I prefer remote-friendly companies and want to approach
    founders or technical leaders. They do not need to be hiring."*
3.  **Apply preferences.** ApplyEmail combines the current request with
    saved defaults such as preferred countries, work mode, company size,
    industries, and exclusions. Search-specific instructions can
    override defaults.
4.  **Review the search interpretation.** The user sees the structured
    criteria ApplyEmail understood and can edit them before research
    starts.
5.  **Research companies.** ApplyEmail discovers candidate companies,
    checks their official websites and other relevant sources, and
    collects company, team, hiring, and contact information.
6.  **Verify and rank.** Results are deduplicated, checked against hard
    constraints, assessed for evidence quality, and ranked for relevance
    to the user's resume and preferences.
7.  **Explore results.** The user reviews company profiles, match
    explanations, sources, job findings, and potential contacts.
8.  **Prepare outreach.** ApplyEmail generates a contextual draft using
    relevant resume experience and verified company information.
9.  **Approve and manage communication.** The user reviews and approves
    messages, connects supported email accounts, and tracks sent
    messages, replies, and follow-ups.
10. **Return to previous research.** The user can revisit saved
    companies, rerun searches, refresh information, and monitor changes.

## Architecture overview

ApplyEmail is organized as a modular application with a user-facing
workspace, an application layer, background research processing,
persistent data storage, and external information providers.

``` mermaid
flowchart TB
    USER[User]
    UI[ApplyEmail Workspace]
    API[Application API]
    AUTH[Identity and Access]
    RESUME[Resume Intelligence]
    SEARCH[Search and Preferences]
    RESEARCH[Research Orchestrator]
    WORKER[Background Research Workers]
    DISCOVERY[Company Discovery]
    COMPANY[Company Research]
    HIRING[Hiring Intelligence]
    CONTACT[Contact Discovery]
    VERIFY[Evidence Verification]
    MATCH[Matching and Ranking]
    OUTREACH[Outreach Workspace]
    EMAIL[Email and Conversation Tracking]
    FOLLOWUP[Follow-up and Monitoring]
    DB[(Persistent Application Data)]
    FILES[(Private File Storage)]
    SOURCES[Search Providers and Public Sources]
    PEOPLE[Contact and Email Data Providers]
    MAIL[Connected Email Provider]

    USER --> UI
    UI <--> API
    API --> AUTH
    API --> RESUME
    API --> SEARCH
    API --> OUTREACH
    API <--> DB
    RESUME --> FILES
    RESUME --> DB
    SEARCH --> RESEARCH
    RESEARCH --> DB
    RESEARCH --> WORKER
    WORKER --> DISCOVERY
    DISCOVERY --> SOURCES
    DISCOVERY --> COMPANY
    COMPANY --> SOURCES
    COMPANY --> HIRING
    HIRING --> SOURCES
    COMPANY --> CONTACT
    CONTACT --> PEOPLE
    HIRING --> VERIFY
    CONTACT --> VERIFY
    COMPANY --> VERIFY
    VERIFY --> MATCH
    MATCH --> DB
    OUTREACH --> DB
    OUTREACH --> MAIL
    MAIL --> EMAIL
    EMAIL --> DB
    FOLLOWUP --> DB
    FOLLOWUP --> WORKER
```

### Architectural responsibilities

-   **Workspace:** Collects the resume, search request, preferences, and
    user decisions; displays progress and research results.
-   **Application API:** Enforces authentication, validation,
    permissions, and business rules. It creates research sessions and
    exposes results to the workspace.
-   **Resume intelligence:** Extracts and stores structured information
    from the user's existing resume. It does not replace the resume with
    a profile-building product.
-   **Search and preferences:** Interprets natural-language requests,
    combines them with saved preferences, and creates a reviewable
    search specification.
-   **Research orchestrator:** Coordinates the stages of a research
    session and tracks its status, progress, errors, and outputs.
-   **Background workers:** Perform slower or rate-limited work outside
    the request-response cycle. Independent research tasks can run
    concurrently.
-   **Company discovery and research:** Finds candidate organizations
    and gathers information from official websites and other relevant
    sources.
-   **Hiring intelligence:** Checks career pages and supported job
    sources. It records findings without assuming that an absence of
    results proves a company is not hiring.
-   **Contact discovery:** Finds relevant professional contacts through
    permitted sources and enrichment providers. Contact data is stored
    with its provenance.
-   **Evidence verification:** Checks claims, records source references
    and retrieval dates, and identifies missing, conflicting, or stale
    information.
-   **Matching and ranking:** Applies explicit user constraints and
    produces explainable relevance scores. It keeps hard exclusions
    separate from soft preferences.
-   **Outreach workspace:** Creates drafts grounded in the user's
    experience and the selected company's evidence. Sending requires
    user approval.
-   **Email and conversation tracking:** Associates messages, threads,
    and replies with the relevant company and contact.
-   **Follow-up and monitoring:** Organizes reminders and refreshes
    previously researched companies or job information.
-   **Persistent data:** Stores canonical company records separately
    from individual research sessions, alongside sources, evidence,
    contacts, jobs, messages, and activity history.

## Research workflow

``` mermaid
flowchart TD
    A[Resume and User Request] --> B[Load Saved Preferences]
    B --> C[Interpret Natural Language]
    C --> D[Create Structured Search Criteria]
    D --> E{User Confirms Criteria?}
    E -->|Edit| C
    E -->|Confirm| F[Create Research Session]
    F --> G[Discover Candidate Companies]
    G --> H[Normalize and Deduplicate]
    H --> I[Research Company Information]
    I --> J[Check Careers and Job Sources]
    I --> K[Discover Relevant Contacts]
    J --> L[Verify Claims and Sources]
    K --> L
    L --> M[Apply Hard Constraints]
    M --> N[Assess Resume and Preference Fit]
    N --> O[Rank and Explain Results]
    O --> P[Save Research Results]
    P --> Q[User Reviews Company and Contact]
    Q --> R[Prepare Outreach Draft]
    R --> S[User Reviews and Approves]
    S --> T[Send Through Connected Email]
    T --> U[Track Conversation and Follow-up]
```

## Evidence and verification model

ApplyEmail should not treat every extracted statement as a confirmed
fact. Each important claim should be represented with:

-   The subject it describes, such as a company, job, or contact.
-   The claim itself, such as location, employee range, role, or hiring
    status.
-   The source URL and source type.
-   The date and time it was retrieved.
-   A verification state: verified, partially verified, conflicting,
    stale, or unknown.
-   Optional confidence or quality indicators with a documented meaning.

Hiring findings should use distinct states:

-   **Hiring found:** A relevant, accessible vacancy was identified.
-   **No vacancy found:** The checked sources did not show a relevant
    vacancy at that time.
-   **Unknown:** Sources could not be checked or did not provide enough
    evidence.

"No vacancy found" must not be interpreted as "the company is not
hiring."

## Matching and ranking

ApplyEmail should combine deterministic filtering with explainable
relevance scoring.

-   **Hard constraints** remove results that violate explicit
    requirements, such as a country restriction.
-   **Soft preferences** influence ranking, such as a preference for a
    small engineering team.
-   **Resume relevance** considers skills, experience, projects, and the
    user's stated goals.
-   **Company relevance** considers industry, technologies, size, work
    arrangement, and other requested attributes.
-   **Hiring evidence** can increase relevance when a suitable opening
    exists, but it must not disqualify companies when the user is open
    to proactive outreach.
-   **Evidence quality** rewards well-supported and recent findings and
    makes uncertainty visible.

Every result should explain why it matched and show the evidence behind
important claims. Scores should not be presented as objective truth.

## Data and memory boundaries

ApplyEmail keeps durable records in its application data rather than
relying on an LLM's conversational memory.

-   Resume information belongs to the user's resume record.
-   Default preferences belong to the user's preference record.
-   A prompt and its interpreted criteria belong to a research session.
-   Company facts and sources belong to canonical company and evidence
    records.
-   A company's appearance in a particular search belongs to that
    research session.
-   Outreach messages, email events, and follow-ups belong to the
    relevant company, contact, and user.

This separation supports repeatable searches, company deduplication,
auditability, and future monitoring.

## Trust, privacy, and responsible use

-   Private resumes and connected-account credentials must be protected.
-   Users should be able to review and correct extracted resume
    information.
-   External website content is untrusted data and must never be allowed
    to override application instructions or permissions.
-   Contact and email information must retain source and retrieval
    information; an email-provider result is not proof of consent or
    current employment.
-   Do not invent email addresses, job openings, people, company facts,
    or personalization.
-   Respect provider terms, website access restrictions, applicable
    privacy rules, and email requirements.
-   Provide user control over sending, follow-up, suppression, and data
    deletion.

## Product boundary

ApplyEmail is a research and outreach assistant. It is not intended to:

-   Guarantee employment or interview outcomes.
-   Claim that every discovered email is deliverable or that every
    contact is still employed.
-   Automatically send bulk unsolicited messages.
-   Circumvent website restrictions or scrape platforms in ways that
    violate their terms.
-   Replace a user's judgment about which company or person to contact.

## Project status

This document describes the intended product and target architecture.
Individual capabilities should be marked as planned, in progress, or
implemented in the project as development proceeds.
