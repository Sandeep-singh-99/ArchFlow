# ArchFlow

Visual database design studio for SQL and NoSQL schemas.

I built ArchFlow to help developers design the database for their own projects. It gives them a place to sketch the data model before writing migrations, understand how tables or collections fit together, and review the effects of a change as the application grows.

![ArchFlow landing page and interactive database flow lab](./screenshot/image.png)

[Portfolio case study](./PORTFOLIO.md) · [Local setup](#getting-started)

## The problem

A static ER diagram can show that two tables are related, but it often leaves developers to find the exact foreign key, trace downstream dependencies, and write matching database definitions by hand. ArchFlow stores the schema and its relationships as an editable graph that also drives impact previews and exports.

## How developers use it

- **Map the data behind a feature.** Start with the entities an application needs, add typed fields, and decide which values are required or unique.
- **Understand how records connect.** See exactly which foreign key points to which primary key. For example, one customer can place many orders, and each order can contain many line items.
- **Define rules where the data lives.** Give an order a status enum with allowed values such as `pending`, `paid`, and `shipped`. Add an index for a common lookup, sketch a view for reporting, or decide whether a MongoDB address belongs in an embedded document or a separate collection.
- **Review changes and carry the design into the project.** Trace the tables and views affected by a proposed drop, then export a diagram for discussion and database definitions for implementation.

## Sharing diagrams with NoteVault Desktop

Share a read-only diagram in the browser or open it in NoteVault Desktop. Editing stays in ArchFlow Studio.

| To share | In ArchFlow |
| --- | --- |
| A browser preview | Choose **Share → Enable sharing**, then copy the preview link. Anyone with the link can view the latest saved diagram. |
| A diagram that NoteVault can sync | With sharing enabled, choose **Copy NoteVault Share URL**. Paste the URL into NoteVault and use **Sync** to fetch saved changes. |
| An offline snapshot | Choose **Export → Export .archflow** or **Share → Download .archflow**. The file includes the current canvas, viewport, and unsaved edits. Publishing is optional. |

Public links are available on Pro and AI plans. **Disable sharing** stops future access through both links. Downloaded copies remain available. Review diagram notes, sample data, and SQL before sharing.

**Preview privacy.** The project owner can see a signed-in visitor’s name, verified email, and profile photo in Share analytics. Guest visits remain anonymous. Offline opens and NoteVault sync requests do not count as browser preview visits.

**JSON access.** Request `GET /api/share/{agentId}` or open `/preview/{agentId}` with `?format=json` or `Accept: application/json`. Published diagrams return `200 OK` with [ArchFlowDocument v1](./types/ArchFlowDocument.ts) JSON. Missing or unpublished diagrams return `404`.

## What ArchFlow does

- **Model SQL and NoSQL visually.** Drag entities onto a React Flow canvas with pan, zoom, a minimap, and automatic Dagre layout. Model SQL tables with typed columns and key constraints, plus views, indexes, functions, triggers, and enums. Model MongoDB collections, documents, embedded objects, references, indexes, and validation rules.
- **Connect relationships at the column level.** Wire primary and foreign keys directly and display one-to-one, one-to-many, many-to-one, or many-to-many cardinality with crow’s-foot markers.
- **Organize large schemas.** Group entities into color-coded domain containers such as Auth, Billing, and Orders. Move related entities together, annotate the canvas with notes and text, and share a read-only project preview.
- **Preview the impact of a drop.** Trace incoming and outgoing foreign keys, follow transitive dependencies, and flag views that reference affected tables. The CASCADE simulator highlights affected entities, explains the risk as safe, moderate, or high, and previews PostgreSQL, MySQL, or MongoDB commands.
- **Export code and diagrams.** Generate PostgreSQL, MySQL, or SQLite DDL, Prisma schema definitions, and MongoDB shell scripts with collection validation rules. Import or export Mermaid ER diagrams and export PNG or SVG images for design reviews and documentation.
- **Draft or extend a schema with AI.** Use a natural-language prompt to propose entities, columns, keys, and relationships. Gemini and LangGraph power the Auto-Connect workflow, which previews proposed changes on the canvas for review before applying them. Studio Chat provides a separate way to discuss the design and use schema tools.

## System design

```mermaid
flowchart TD
    Developer["Developer"] --> Studio["Next.js studio"]
    Studio -->|"Sign in"| Clerk["Clerk"]
    Studio --> Canvas["React Flow schema canvas"]
    Canvas <-->|"Save and load nodes and edges"| Convex[("Convex projects and schema graphs")]
    Canvas --> Layout["Dagre auto-layout"]
    Canvas --> Cascade["CASCADE impact preview"]
    Canvas --> Export["SQL, Prisma, MongoDB, Mermaid, PNG, and SVG exports"]

    Canvas -->|"Prompt and current schema"| AutoConnect["Next.js AI Auto-Connect API"]
    AutoConnect <-->|"Generate schema suggestions"| AI["LangGraph and Google Gemini"]
    AutoConnect -->|"Preview changes for review"| Canvas

    Studio -->|"Choose a paid plan"| Checkout["Next.js checkout and webhook routes"]
    Checkout <-->|"Create orders and verify payments"| Razorpay["Razorpay"]
    Checkout -->|"Record payment and update plan"| Convex
```

The canvas graph connects these workflows. An enum or foreign key added in the editor becomes part of the saved project and can be used by the relevant exporter. The simulator reads relationships to preview affected entities, and AI suggestions return to the canvas for review before they become part of the design.

## Engineering decisions

- **Use the graph for both editing and analysis.** Typed nodes represent schema elements, while edges retain the field handles that identify the participating columns. The simulator follows dependency edges with cycle protection, and the export tools use the same canvas data.
- **Separate editing from persistence.** Next.js and React handle the studio and its controls. Convex stores projects and schema graphs and serves reactive data to the dashboard and studio. Clerk provides sign-in.
- **Enforce product limits on the server.** The Free tier includes one project, the visual canvas, and database export. Pro adds a 15-project allowance, domain grouping, cascade previews, and Mermaid. The AI tier adds the Copilot and Studio Chat, with a default allowance of 9,999 projects. The UI uses shared feature rules, and Convex checks project limits when users create or duplicate projects.
- **Verify payments before updating access.** Next.js creates Razorpay orders and uses HMAC-SHA256 to verify payment and webhook signatures. Convex records payments and updates plan access. The billing dashboard shows monthly and yearly access terms, promotional pricing, payment status and transaction IDs, and plan expiry. The admin area manages plans, users, feedback, analytics, and earnings.

## Technology stack

- **Frontend:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Radix UI, Lucide React, and next-themes
- **Visual editor and exports:** React Flow 12, Dagre, Shiki, and html-to-image
- **Backend, sign-in, and payments:** Convex, Clerk, and Razorpay
- **AI:** Google Gemini, LangChain, and LangGraph

## Example workflow

In an e-commerce schema, group accounts under Auth and purchases under Orders, then connect the orders table to customers through a foreign key. Preview the effect of dropping the customers table to see which relationships and views need attention. Export PostgreSQL DDL for review and a Mermaid ER diagram for the project documentation.

[View the source code](https://github.com/Sandeep-singh-99/ai-agent-builder-platform)

## Getting started

1. Install Node.js 20.9 or later and use npm with the committed lockfile.
2. Clone the repository and install dependencies.

   ```bash
   git clone https://github.com/Sandeep-singh-99/ai-agent-builder-platform.git
   cd ai-agent-builder-platform
   npm ci
   ```

3. Create `.env.local` using the example below and configure a Convex development deployment.
4. Start Convex with `npx convex dev` and Next.js with `npm run dev` in separate terminals.
5. Open [localhost:3000](http://localhost:3000).

### Environment variables

```dotenv
CONVEX_DEPLOYMENT=
NEXT_PUBLIC_CONVEX_URL=
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL=/dashboard
NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL=/dashboard
CLERK_JWT_ISSUER_DOMAIN=
GOOGLE_API_KEY=
RAZORPAY_KEY_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
CONVEX_SERVER_SECRET=
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

- **Clerk and Convex.** Configure the Clerk `convex` JWT template with audience `convex` and verified primary-email claims (`email` and `email_verified`). Set `CLERK_JWT_ISSUER_DOMAIN` to the Clerk Frontend API URL in Convex. The provider in `convex/auth.config.ts` reads this setting. Use `{{user.primary_email_address}}` for `email` and `{{user.email_verified}}` for `email_verified`. Deploy the Convex functions and auth configuration together. [Convex and Clerk setup](https://docs.convex.dev/auth/clerk)
- **Gemini.** Set `GOOGLE_API_KEY` on the Next.js server for the AI tools. The key manager also supports a comma-separated `GEMINI_API_KEYS` pool.
- **Razorpay.** Set the checkout keys and webhook secret on the Next.js server, and configure the same `CONVEX_SERVER_SECRET` in Next.js and Convex. Use the billing dashboard at `/dashboard/pricing` to review plan access and transactions.

### Verification

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

## Project architecture

```text
├── app/
│   ├── (auth)/                    # Clerk sign-in / sign-up routes
│   ├── admin/                     # Admin dashboards (analytics, earnings, feedback, plans, users)
│   ├── agent-builder/             # Visual schema canvas workspace
│   │   ├── [agentId]/             # Dynamic route per schema project
│   │   ├── _components/           # Studio tools, header, chat drawer, CascadeSimulatorDialog
│   │   ├── _customNodes/          # React Flow custom SQL & NoSQL table nodes
│   │   └── _customEdges/          # ER relationship edges & cardinality markers
│   ├── api/                       # API route handlers (AI chat, Razorpay checkout & webhook)
│   ├── dashboard/                 # Projects dashboard & template selector
│   │   └── pricing/               # Subscription tiers & Razorpay checkout
│   ├── globals.css                # Tailwind CSS 4 theme variables
│   ├── layout.tsx                 # Root layout with ClerkProvider & ConvexClientProvider
│   └── page.tsx                   # Landing page
├── components/
│   ├── feedback/                  # User feedback modal
│   ├── landing/                   # Hero, Features, Pricing, InteractiveLab, Navbar, Footer
│   ├── plans/                     # LockedFeatureToast.tsx, PlanUpgradeModal.tsx
│   └── ui/                        # Reusable Radix UI primitives
├── context/                       # React contexts (WorkflowContext, UserDetailContext)
├── convex/                        # Convex reactive mutations, queries, actions & schema.ts
├── lib/                           # Core utilities, autoLayout, exporters (SQL, NoSQL, Mermaid)
│   ├── ai/                        # LangGraph AI agent orchestration
│   ├── planAccess.tsx             # Canonical subscription tiers, feature flags & quotas
│   ├── razorpayClient.ts          # Razorpay SDK loader & types
│   ├── schemaClassifier.ts        # SQL vs NoSQL schema detector
│   └── sqlDdlExporter.ts          # Relational DDL exporter
└── types/                         # Shared TypeScript interfaces (AgentTypes.tsx)
```
