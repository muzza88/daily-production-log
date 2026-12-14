# Daily Production Log

A mobile-friendly staff app for logging daily product production. Entries sync across devices through Supabase and are visible to signed-in team members.

## Set up the shared database

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard, open **SQL Editor**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql), and run it.
3. In **Project Settings → API**, copy the **Project URL** and **anon/public key**.
4. Replace the two placeholder values in [`config.js`](config.js) with those values. The public anon key is meant for browser use; the table's row-level security policies protect the records. Never put a `service_role` key in this app.
5. In **Authentication → Providers**, keep Email enabled. Disable public sign-ups, then invite/create accounts for staff in **Authentication → Users**. Give each staff member their own account.

The database policies allow authenticated team members to read and delete all production entries and add new entries. Only signed-in users can access the table. Do not remove the row-level security policies.

## Run the app

Serve the repository root as static files. For a quick local preview, run `python3 -m http.server 8000` and visit `http://localhost:8000`. For staff access, publish the static files to a hosting service such as GitHub Pages, Netlify, or Cloudflare Pages, then share the hosted URL with your staff. `config.js` must be included in the published files.

## What it records

- Production date, shift, staff member, product, quantity, and unit
- Optional notes
- A selected-day view and summary of entries, products, and staff
- Staff performance reports for a selected date, Monday–Sunday week, or calendar month, with all staff compared by production quantity per unit
- Downloadable PDF copies of the report; monthly PDFs include staff comparison graphs by unit
- Shared signed-in access across devices, with delete confirmation

Supported units are `units`, `kg`, `g`, `litres`, `boxes`, `cases`, and `batches`. Change the matching options in `index.html` and allowed values in `supabase/schema.sql` together if your team needs different units.

Report performance is based on logged entry counts, distinct products, and quantities produced per unit; quantities with different units are not combined. PDF downloads use jsPDF from jsDelivr, so an internet connection is required to load the PDF library.
