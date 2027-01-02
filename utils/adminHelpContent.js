// "How this page works" guides for every Admin page (shown by the
// <oncd-help page="…"> button — utils/adminShell.js). Plain text with two
// bits of markup: **bold** and [label](href). Keep each guide in step with
// its page when a feature changes.
//
// Shape: { title, intro, sections: [{ h, icon, text?, steps?|items? }], tip?, related? }
// The first section opens by itself; the rest start folded.

export const HELP = {
  dashboard: {
    title: 'Dashboard',
    intro: 'Your starting point: what needs you today, how the business is doing, and shortcuts to the pages you use most. It refreshes itself every minute while it is open.',
    sections: [
      { h: 'What you see here', icon: '◎', items: [
        '**Today** — the dark banner: inquiries waiting for a reply, sign-ups to approve and new messages (tap one to go there), plus today’s inquiries, sign-ups and wishlist saves. When nothing is waiting it tells you you’re all caught up.',
        '**Period (7 days · 30 days · 90 days · 12 months)** — changes every number and chart below it. Each number is compared with the period just before (for example the 30 days before the last 30).',
        '**Inquiries over time** — one bar per day, week or month. Point at a bar (or focus the chart and use the arrow keys) to read it; the dashed line is the average. **Show table** lists the same numbers.',
        '**Inquiry pipeline** — how many inquiries from the period are awaiting reply, replied or closed, and which channel they came through.',
        '**Most wanted** — the pieces customers asked about or saved most in the period. Click a name to open it on the website.',
        '**Where your buyers are** — registered customers by country (rejected accounts are left out).',
        '**Catalog health** — how many live products have a photo or video, a price and a category, and the split between diamonds, jewelry and gemstones.',
        '**Milestones & records** — how close you are to the next round number, your best day and busiest day of the week.',
        '**Latest inquiries** and **Live activity** — the newest requests, and everything customers and the team did, newest first. Repeated team changes are grouped (“×12”).',
        'All days are counted in Hong Kong time, the same clock as Sales & Discounts.',
      ] },
      { h: 'A good daily routine', icon: '✓', steps: [
        'Answer new **Inquiries** (the red number in the menu shows how many are waiting).',
        'Read new **Contact Messages**.',
        'Approve or reject new accounts in **User Approval** so buyers can see prices.',
        'Add or update stock in **Products**.',
      ] },
      { h: 'How the admin panel fits together', icon: '⇄', items: [
        '**Customers** — Inquiries, Contact Messages, User Approval and Exclusive Collection: everything about the people who buy from you.',
        '**Catalog** — Products, plus the lists they use: Categories (how shoppers browse), Attributes (shape, colour, metal…), Sales & Discounts and Product Types (which catalogs are online).',
        '**Website** — Homepage, About Page, Social Media, SEO, Meta Pixel and Google Tag Manager: what visitors read, where they can follow you, and how Facebook, Instagram and Google measure your adverts.',
        '**System** — Settings (contact details, prices), Roles (who can open what) and Audit Reports (the change log).',
      ] },
      { h: 'Setting up a new catalog — the order that works', icon: '①', steps: [
        '[Product Types](AdminProductTypes.dc.html): make sure the catalog is switched on.',
        '[Categories](AdminCategories.dc.html): create the collections, piece types or stones shoppers will browse by.',
        '[Attributes](AdminAttributes.dc.html): set up the lists for shape, colour, metal, certificate.',
        '[Products](AdminProducts.dc.html): add pieces one by one or import an Excel sheet.',
        '[Homepage](AdminHomepage.dc.html): choose which sections and tiles show them off.',
      ] },
    ],
    tip: 'Every page has this **How this page works** button in the top right. The menu only shows the pages your role can open.',
  },

  inquiries: {
    title: 'Inquiries',
    intro: 'Every request a customer sends — from the cart or a product’s **Inquire** button — lands here. You reply here, and the customer sees your reply in their account and by email.',
    sections: [
      { h: 'Answer an inquiry', icon: '✉', steps: [
        'Pick an inquiry from the list (newest first). “Awaiting reply” ones need you.',
        'Read the pieces they asked about and any note they added.',
        'Write your reply at the bottom and send it. The status turns to **Replied** and the customer is emailed.',
        'When the conversation is finished, set it to **Closed**.',
      ] },
      { h: 'Finding an inquiry', icon: '⌕', items: [
        'Search by reference number, #id, Customer ID, name, company, email or SKU.',
        'Filter by channel (WhatsApp, Email, LINE, Skype) and by registered customers or guests.',
        'Open the customer’s profile from an inquiry to see their account and other inquiries.',
      ] },
      { h: 'How it works', icon: '⚙', items: [
        'A customer’s reply moves the inquiry back to **Awaiting reply**, so nothing gets missed.',
        'The red number in the menu counts inquiries waiting for you.',
        'Inquiries record the price the customer saw at the time, including any discount.',
        'Changing a status also updates the customer’s own Inquiry History.',
      ] },
    ],
    tip: 'If you see “Turn on conversation threads”, run the SQL shown once in Supabase — it adds reference numbers and in-app replies. Statuses work without it.',
    related: [['User Approval', 'AdminUsers.dc.html'], ['Contact Messages', 'AdminContact.dc.html']],
  },

  contact: {
    title: 'Contact Messages',
    intro: 'Messages sent from the website’s Contact page. Unlike inquiries, they aren’t about a specific product.',
    sections: [
      { h: 'Handle a message', icon: '✉', steps: [
        'Click **Open** on a message.',
        'Reply in the conversation box — or use the Email, Call and WhatsApp buttons to contact them directly.',
        'Set the status as you go: **New → In Progress → Replied → Closed**.',
      ] },
      { h: 'Good to know', icon: 'i', items: [
        'If the sender has an account, “Registered customer →” links to it, and “Their inquiries →” shows what they asked about before.',
        '“Customer replied” marks messages where they wrote back.',
        'Delete only spam — deleted messages can’t be brought back.',
      ] },
    ],
    related: [['Inquiries', 'AdminInquiries.dc.html'], ['User Approval', 'AdminUsers.dc.html']],
  },

  users: {
    title: 'User Approval',
    intro: 'Every customer account. New sign-ups start as **Pending** — approving them lets them log in and (depending on Settings) see prices.',
    sections: [
      { h: 'Approve a new customer', icon: '✓', steps: [
        'Filter by **Pending** (or follow the Dashboard link).',
        'Click **Details** to check their company, country, business type and the message they left.',
        'Click **Approve** to give access, or **Reject** if they aren’t a fit.',
      ] },
      { h: 'The statuses', icon: '◐', items: [
        '**Pending** — signed up, waiting for you. Can’t log in yet.',
        '**Approved** — can log in, send inquiries and see prices when Settings allow it.',
        '**Suspended** — access removed for now; **Reactivate** brings it back.',
        '**Rejected** — sign-up declined.',
      ] },
      { h: 'Finding people', icon: '⌕', items: [
        'Every account has a 6-digit **Customer ID** — customers quote it when they call you.',
        'Search by ID, name, email, phone, company, city or country; filter by email-verified, country or Exclusive members.',
        '“Email not verified” means they haven’t clicked the link in their welcome email yet.',
      ] },
      { h: 'Exclusive Collection access', icon: '◆', text: 'In an approved customer’s details you can give or remove Exclusive Collection access and email them an invitation. The full member list lives on the Exclusive Collection page.' },
    ],
    related: [['Exclusive Collection', 'AdminExclusive.dc.html'], ['Settings › Price Visibility', 'AdminSettings.dc.html']],
  },

  exclusive: {
    title: 'Exclusive Collection',
    intro: 'Members-only stock. Pieces you add here are seen **only** by the customers you make members. Everyone else never sees them, or any sign the collection exists.',
    sections: [
      { h: 'Add members', icon: '+', steps: [
        'Click **+ Add members**.',
        'Search approved customers and tick the ones to invite.',
        'Optionally add a note for your team and tick “Email each new member a personal invitation”.',
      ] },
      { h: 'Add pieces', icon: '◆', steps: [
        'Click **+ Add pieces**, search and tick pieces — or paste a list of SKUs.',
        'Ticked pieces disappear from the public site at once and appear for members only.',
        'You can also tick “Exclusive” in a product’s form, use the bulk action in Products, or the Exclusive column in Excel.',
      ] },
      { h: 'How privacy works', icon: '🔒', items: [
        'For non-members the pieces don’t exist: not in catalogs, search, filters, counts, homepage, recommendations — a direct link says “not found”.',
        'Members see them in the normal catalogs with a small badge, plus their own homepage section, menu link and collection page.',
        'Access needs an approved account. Removing access or suspending the account takes effect on their very next click.',
      ] },
      { h: 'Naming', icon: '✎', text: 'The collection’s name, intro and badge text come from the Homepage section “Exclusive Collection”.' },
    ],
    tip: 'Don’t create a category called “Exclusive Collection” — a category is shown to every shopper. Use this page instead.',
    related: [['User Approval', 'AdminUsers.dc.html'], ['Products', 'AdminProducts.dc.html'], ['Homepage', 'AdminHomepage.dc.html']],
  },

  products: {
    title: 'Products',
    intro: 'Every diamond, jewelry piece and gemstone. Switch between the three catalogs with the tabs at the top.',
    sections: [
      { h: 'Add a product', icon: '+', steps: [
        'Pick the catalog tab (Diamonds, Jewelry or Gemstones) and click **+ Add**.',
        'Add photos and videos — drag to reorder; the first one is the cover shoppers see.',
        'Fill in the SKU, choose its **Collection** (or **Stone** for gemstones, plus **Piece type** for jewelry), then the details.',
        'Set the price, and optionally a discount or a price-visibility override.',
        'Click **Save Product**. Nothing is saved before that.',
      ] },
      { h: 'Add or update many at once (Excel)', icon: '⇪', steps: [
        '**Download Template** for the catalog you’re on, or **Export** existing stock to edit it.',
        'Fill one row per product. Existing SKUs are updated, new SKUs are created.',
        '**Import Excel** shows a preview first — new, updated, unchanged and any problems — before anything is saved.',
      ] },
      { h: 'Working with many products', icon: '☰', items: [
        'Tick products (or a whole page) to **Make Active / Hide**, **★ Feature** on the homepage, make Exclusive, set price visibility, add a **Discount…**, **Set badge…** or **Delete**.',
        'Filter by status, featured, on sale, exclusive, badge, category, missing photos or metal; search by SKU, category or specs.',
        '**Active** products are on the site; **Hidden** ones stay here only.',
      ] },
      { h: 'Badges (Best Seller, New Arrival…)', icon: '✦', items: [
        'A small label on the product photo — on catalog cards, the homepage and the product page. Each product shows at most one.',
        '**Pick one** in the product’s Edit form (Badge), or tick products and use **Set badge…**. Choose “No badge” to keep a product free of any badge.',
        '**Automatic badges**: “New Arrival” on pieces added in the last few days, and “Certified” on pieces with a lab certificate. A badge you pick replaces them.',
        'The **Badges** button at the top switches all badges on or off for the whole website and sets the automatic ones. The **sale ribbon is separate** — it always shows on offers.',
        'In the list, a dashed badge is automatic; a greyed one is hidden because badges are switched off.',
      ] },
      { h: 'Dropdowns come from your lists', icon: '⇄', items: [
        'Collection, Piece type and Stone come from [Categories](AdminCategories.dc.html).',
        'Shape, Colour, Certificate, Metal, Gold purity and Metal colour come from [Attributes](AdminAttributes.dc.html) — each catalog uses its own lists.',
        'A gemstone’s **Origin** follows its Stone: “Lab Ruby” is always Lab Created. Its **Display name** (e.g. “Burma Ruby”) is optional — blank uses the stone’s name, and that automatic name follows the stone if you change it later.',
      ] },
      { h: 'Photos & videos', icon: '▣', items: [
        'Everything is made square automatically; use ✎ Edit to move or zoom the frame.',
        'Videos are compressed and muted on save; phone videos up to 200 MB are fine.',
        'For certificates, paste the lab’s verify link ending where the report number goes — the number is added automatically.',
      ] },
    ],
    related: [['Product Order', 'AdminCatalogOrder.dc.html'], ['Categories', 'AdminCategories.dc.html'], ['Attributes', 'AdminAttributes.dc.html'], ['Sales & Discounts', 'AdminSales.dc.html']],
  },

  productorder: {
    title: 'Product Order',
    intro: 'Choose what shoppers see first on the Diamonds, Jewelry and Gemstones pages, and what goes to the end. Each catalog has its own tab. Nothing changes on the website until you click **Save Product Order**.',
    sections: [
      { h: 'How products are ordered', icon: '⇅', items: [
        '**Newest first** — your latest uploads at the top, which is how the website has always worked. One big upload of a single kind (say, 70 black diamonds) fills the first pages.',
        '**Mixed variety** (recommended) — every page shows a fair mix. Pick what to **Mix by**: color family, shape, jewelry type, stone… Each group is spread evenly over all the pages, so a group that’s a quarter of your stock is about a quarter of every page.',
        'Tick **Change the mix every day** to show returning visitors something new while keeping the mix.',
        '**Shuffled daily** — a random order that changes every night at midnight, Hong Kong time. It stays the same all day, so paging and the Back button work as shoppers expect.',
        '**Color family** reads the color name the way gemologists do: “Fancy Brownish Pink” is pink, “Fancy Pink-Brown” is brown, and D–Z grades count as white.',
      ] },
      { h: 'Pin, show first, show last', icon: '★', items: [
        '**Pinned to the top** — single pieces every visitor sees first, in exactly your order. Search by SKU, shape or color and click **+ Pin**.',
        '**Show first** — groups you want near the top, such as a color or shape that’s in demand. Example: *Color family is Pink*, or *Carat weight is at least 1 ct*.',
        '**Show last** — groups you still want on sale but not in front, such as a color you have a lot of, or **pieces with no photo or video**. You can also move single pieces to the end.',
        'Inside “Show first”, the middle and “Show last”, your chosen order (mixed, newest or shuffled) still applies, so a big boosted group doesn’t come as one long run.',
        'If a piece fits both a “Show first” and a “Show last” group, it’s shown first. Pinning or moving a single piece always beats the groups.',
      ] },
      { h: 'Preview and what shoppers get', icon: '◉', items: [
        'The **Preview** shows the page exactly as guests will see it, 24 to a page, including changes you haven’t saved yet. Badges show why a piece is where it is.',
        'On the website this order is called **Recommended**, and pages open with it. Shoppers can still sort by newest, price or carat, and filters keep your order.',
        'A pinned piece that’s hidden, deleted or members-only simply isn’t shown. It comes back into place if you show it again.',
        'Instead of hiding a whole group (for example your black diamonds), you can keep them on sale and put them in **Show last**.',
      ] },
    ],
    related: [['Products', 'AdminProducts.dc.html'], ['Homepage', 'AdminHomepage.dc.html'], ['Product Types', 'AdminProductTypes.dc.html']],
  },

  categories: {
    title: 'Categories',
    intro: 'Categories are how shoppers **browse**. Each product sits in exactly one. Details a product *has* — shape, colour, metal, certificate — are Attributes, not categories.',
    sections: [
      { h: 'What each catalog has', icon: '▦', items: [
        '**Diamonds › Collections** — the pills at the top of the Diamonds page.',
        '**Jewelry › Collections** — the pills at the top of the Jewelry page (e.g. Bridal, Gold Jewelry).',
        '**Jewelry › Piece types** — Rings, Earrings, Pendants… the “Piece type” filter and the homepage “Shop Jewelry by Type” row.',
        '**Gemstones › Natural / Lab-created stones** — Ruby, Lab Ruby… the “Stone” filter and the homepage “Shop Gemstones” row. The stone also sets a gemstone’s origin.',
      ] },
      { h: 'Add, rename, reorder', icon: '+', steps: [
        'Choose the catalog card, then the list (if it has more than one).',
        'Click **+ Add …**, type the name and save.',
        '**Rename** changes the name everywhere; the products stay where they are.',
        'Drag ⠿ to change the order shoppers see. It saves by itself.',
      ] },
      { h: 'The “On the site” column', icon: '●', items: [
        '**Showing** — switched on and has live products; shoppers can pick it.',
        '**Hidden while empty** — switched on but nothing live in it yet; it appears by itself once a product goes live.',
        '**Switched off** — never shown. Its products still appear under “All”.',
      ] },
      { h: 'Overlaps — keep lists clean', icon: '!', items: [
        'An “Overlaps” tag means the entry repeats something the site already does — for example “Natural Diamonds” (that’s about the stone, not a way to browse), “Certified Diamonds” (the Certification filter does this) or “Exclusive Collection” (use the Exclusive Collection page).',
        'Because a product can sit in only one category, mixing ideas forces you to choose — a certified natural diamond can’t be in both.',
        '**Switch off** is the safe fix: nothing is deleted.',
      ] },
      { h: 'Deleting', icon: '✕', text: 'Delete only works when no product uses the entry. Otherwise move those products to another category first — or just switch it off.' },
    ],
    tip: 'Rule of thumb: if shoppers would want to combine it with other choices (“oval AND GIA AND under 2ct”), it’s an Attribute. If it’s a shelf they walk to, it’s a Category.',
    related: [['Attributes', 'AdminAttributes.dc.html'], ['Products', 'AdminProducts.dc.html'], ['Homepage', 'AdminHomepage.dc.html']],
  },

  attributes: {
    title: 'Attributes',
    intro: 'The lists of details a product has — shapes, colours, certificates, metals. They fill the product-form dropdowns, the storefront filters and the homepage “Shop by” rows. Diamonds, Jewelry and Gemstones each keep their own lists.',
    sections: [
      { h: 'Manage a list', icon: '☰', steps: [
        'Choose the catalog card, then the list tab (e.g. Jewelry › Metals).',
        '**+ Add** a value; drag to reorder; switch a value off to hide it from shoppers.',
        '**Edit** a value to rename it — leave the box ticked to update the products that use it too (that catalog only).',
      ] },
      { h: 'Setting up a catalog’s own list', icon: '✦', steps: [
        'A tab marked “not set up” uses the Diamonds list for now (or has no list yet).',
        'Pick how to start: the values your products already use, a copy of the Diamonds list, or both.',
        'Click a value to leave it out, add more, then **Create the list**. From then on it’s independent of Diamonds.',
      ] },
      { h: 'Misspellings & merging', icon: '⇉', items: [
        '“Missing” values are ones typed on products that aren’t in the list (e.g. “Cushion Modified”).',
        '**Merge** one into a list value: shoppers filtering by that value then find those products too. You can merge all of them or only the stones you tick.',
        'A row’s count shows “own” products plus merged ones.',
      ] },
      { h: 'Where lists show up', icon: '⇄', items: [
        'Product form dropdowns (and Excel import checks) for that catalog.',
        'Storefront filters — **only the Enabled values** of these lists (plus values merged into them), each with a count. A value with no products, a Disabled value, or one in the “missing from this list” box is never shown to shoppers.',
        'To stop a value appearing in the filter: **Disable** it. To make a “missing” value filterable: **Merge** it into a list value (best for spelling variants) or **+ Add** it.',
        'Homepage rows: Shop Diamonds by Shape; Shop Gemstones by colour or shape.',
      ] },
    ],
    tip: 'If a Jewelry/Gemstones tab shows a one-time SQL box, run it once in Supabase — it lets those catalogs keep their own lists.',
    related: [['Categories', 'AdminCategories.dc.html'], ['Products', 'AdminProducts.dc.html'], ['Homepage', 'AdminHomepage.dc.html']],
  },

  sales: {
    title: 'Sales & Discounts',
    intro: 'Run a **sale** to discount many products at once, or give single products **their own discount**. Shoppers see the badge, the sale price and the original price crossed out.',
    sections: [
      { h: 'Create a sale', icon: '%', steps: [
        'Click **+ New sale** and give it a name (and optionally the label shoppers see).',
        'Choose % off or $ off and the amount.',
        'Choose what it applies to: the whole store; product types, jewelry piece types and a price range; or a list of SKUs (with exceptions).',
        'Set start and end (blank start = now; quick buttons for +3 days, +1 week…).',
        'Optionally show a **catalog banner** with a countdown and a “Shop the sale” button.',
      ] },
      { h: 'Single-product discounts', icon: '★', items: [
        '**+ Discount products** — pick products and set their own discount.',
        'Also possible in the product form, the Products bulk “Discount…” action and the Excel Discount columns.',
        '“Never discount” keeps a product at full price during every sale.',
      ] },
      { h: 'Which discount wins', icon: '⚖', items: [
        'A product’s own discount always wins while it runs.',
        'Otherwise, when several sales cover it, the customer gets the biggest saving. Discounts never stack.',
        'Where a visitor can’t see prices, they still see the badge — never the numbers.',
      ] },
    ],
    related: [['Products', 'AdminProducts.dc.html'], ['Settings › Price Visibility', 'AdminSettings.dc.html']],
  },

  producttypes: {
    title: 'Product Types',
    intro: 'Switch a whole catalog — Diamonds, Jewelry or Gemstones — on or off for customers.',
    sections: [
      { h: 'What switching off does', icon: '⏻', items: [
        'Hides the catalog everywhere straight away: menus, footer, homepage sections, slides and banners linking to it, its pages, recommendations, saved items and the cart.',
        'Nothing is deleted. Products stay here in the admin and come back exactly as they were when you switch it on.',
        'Its homepage sections show “Hidden — … switched off” in the Homepage builder.',
      ] },
      { h: 'Where did the other switches go?', icon: '?', items: [
        'Prices are now controlled in one place: [Settings › Price Visibility](AdminSettings.dc.html) (site-wide) or per product in its form.',
        'The old “Videos” and “Certificates” switches were removed — they didn’t change anything on the site.',
      ] },
    ],
    related: [['Settings', 'AdminSettings.dc.html'], ['Homepage', 'AdminHomepage.dc.html']],
  },

  homepage: {
    title: 'Homepage',
    intro: 'Build the homepage from sections: choose which show, in what order, and what they say. Changes go live as soon as you save.',
    sections: [
      { h: 'Arrange the page', icon: '⇅', steps: [
        'Drag sections (or use the arrows) to change their order.',
        'Use the switch to hide or show a section.',
        'Click **Customize** to edit its headings, text and settings. **Reset to defaults** undoes your edits.',
        'The chip next to a name tells you why a section may not show (e.g. “Hidden until you star products”).',
      ] },
      { h: 'The “Shop by” rows (Shape, Jewelry, Gemstones)', icon: '◇', items: [
        'Each tile comes from a list: diamond shapes (Attributes), jewelry piece types or collections, gemstone stones, colours or shapes (Categories / Attributes).',
        'In **Customize › Tiles** you can hide tiles, change their order and choose **which piece and photo** each tile shows — or leave it on Automatic (newest live piece with a photo).',
        'Tiles with nothing in stock can be hidden or shown as “On request”.',
      ] },
      { h: 'The other tabs', icon: '▤', items: [
        '**Hero Carousel Slides** — the big slides at the top: photo, text and buttons. Use landscape photos of one size for every slide (1920×1080, 16:9, is ideal): the banner takes its shape from the first slide’s photo and shows the whole picture — on phones the text sits on a dark panel below the photo instead of over it.',
        '**Content Blocks** — the promo banner, editor’s-pick spotlight and “Our Story” teaser.',
        '**Collections** — the Diamonds / Jewelry / Gemstones cards; a card hides itself while its catalog is switched off.',
        '**Why Choose Us** — the homepage selling points (the About page has its own list).',
      ] },
      { h: 'Featured & favourites', icon: '★', text: 'The Featured section shows products you star in Products (★ Feature). Customer Favourites ranks the most-requested pieces and appears once 3+ products have inquiries.' },
    ],
    tip: 'Use **View live homepage ↗** to check your changes the way visitors see them.',
    related: [['Products', 'AdminProducts.dc.html'], ['Categories', 'AdminCategories.dc.html'], ['Attributes', 'AdminAttributes.dc.html']],
  },

  about: {
    title: 'About Page',
    intro: 'Everything on the public About page, section by section.',
    sections: [
      { h: 'Sections you can edit', icon: '✎', items: [
        '**Page Text** — the intro, “Our Story”, Mission and Vision.',
        '**Our Team** — people with photo, name and role.',
        '**Timeline / Milestones** — your company history.',
        '**Certifications** — memberships and certificates you hold.',
        '**Factory & Manufacturing Gallery** — photos and videos; the first is the large featured tile.',
        '**Why Choose Us** — the About page’s own selling points (separate from the homepage ones).',
      ] },
      { h: 'Tips', icon: 'i', items: [
        '**Our Team** and **Timeline** cards can be dragged to change their order.',
        'To hide something, delete it — there is no on/off switch on this page.',
        'Gallery photos look best at 1600×1200 px (4:3).',
      ] },
    ],
    related: [['Homepage', 'AdminHomepage.dc.html'], ['SEO', 'AdminSeo.dc.html']],
  },

  seo: {
    title: 'SEO',
    intro: 'What Google and social media show for your main pages: the title and the short description under it.',
    sections: [
      { h: 'Writing good meta text', icon: '✎', items: [
        '**Meta Title** — about 50–60 characters. Lead with what you sell: “Certified Loose Diamonds | ONCD”.',
        '**Meta Description** — about 140–160 characters. Say who it’s for and why to click.',
        'Each page should have its own title and description.',
      ] },
      { h: 'How it works', icon: '⚙', text: 'Click Save — search engines pick up the change the next time they visit the page, which can take a few days.' },
    ],
    related: [['Meta Pixel', 'AdminMetaPixel.dc.html'], ['Google Tag Manager', 'AdminGoogleTag.dc.html'], ['Settings', 'AdminSettings.dc.html']],
  },
  metapixel: {
    title: 'Meta Pixel',
    intro: 'Connects your website to Facebook and Instagram adverts: Meta learns which pages people visit and what they do, so it can measure your ads and show them to the right people.',
    sections: [
      { h: 'Set it up or change the pixel', icon: '⚙', steps: [
        'In **Meta Events Manager**, open your pixel and copy its **Pixel ID** — the 15–16 digit number under its name.',
        'Paste it into **Pixel ID** here and make sure the switch is on.',
        'Click **Save Meta Pixel Settings**. It’s live on every page of the website straight away — no code to copy anywhere.',
      ] },
      { h: 'What gets sent', icon: '◎', items: [
        '**Page viewed** — every page. Always on while the pixel is on.',
        '**Product viewed**, **Search**, **Added to inquiry cart**, **Saved for later** — what visitors are interested in.',
        '**Inquiry sent** (Meta calls it a “Lead”) — an inquiry by WhatsApp, email or LINE. The best event to optimise your adverts for.',
        '**Contact** — a Contact-page message, or a tap on your WhatsApp, phone, email, LINE or Skype link.',
        '**Account created** — a new customer confirmed their email.',
        'Untick any event you don’t want to send. The admin panel itself is never tracked.',
      ] },
      { h: 'Advanced matching', icon: '⇄', text: 'When it’s on, a signed-in customer’s email, phone and customer number are scrambled into a one-way code and given to Meta, so more visits and inquiries match a Facebook or Instagram account. Off by default. While it’s on, the Privacy and Cookie Policy pages mention it automatically.' },
      { h: 'Domain verification', icon: '⌂', steps: [
        'In Meta **Business settings → Brand safety and suitability → Domains**, add your domain and choose **Meta-tag verification**.',
        'Copy the meta-tag Meta shows, paste it into **Verification code** here (the whole tag is fine) and save. It goes on your home page at once — whether or not the pixel is on.',
        'Back in Meta, click **Verify domain**. Meta can take up to 72 hours to see it.',
        'Leave the code here afterwards — Meta checks it again from time to time.',
      ] },
      { h: 'Check it’s working', icon: '✓', steps: [
        'Install Meta’s free **Meta Ads Data Advisor** extension for Chrome (formerly “Meta Pixel Helper”), open your website and click its icon — it shows your pixel ID and each event.',
        'Or in Events Manager open **Test events**, enter your website address and browse — events appear within seconds.',
        'Events Manager shows the pixel as **Active** within about 20 minutes.',
      ] },
      { h: 'Switching it off', icon: '○', text: 'Turn the switch off and save: the pixel code is removed from every page at once and nothing more is sent to Meta. Your Cookie and Privacy Policy pages go back to saying no tracking is used.' },
    ],
    tip: 'Use one pixel for this website. If you change the Pixel ID, your adverts and audiences in Meta need to use the new pixel too.',
    related: [['Google Tag Manager', 'AdminGoogleTag.dc.html'], ['SEO', 'AdminSeo.dc.html'], ['Audit Reports', 'AdminAudit.dc.html']],
  },
  googletag: {
    title: 'Google Tag Manager',
    intro: 'Puts your Google Tag Manager container on every page of the website. Whatever you set up inside Tag Manager — Google Analytics, Google Ads conversions and so on — then runs on the site.',
    sections: [
      { h: 'Set it up or change the container', icon: '⚙', steps: [
        'In **Google Tag Manager** (tagmanager.google.com), copy your **container ID** — it starts with GTM- and is shown at the top, next to the workspace name.',
        'Paste it into **Container ID** here and make sure the switch is on.',
        'Click **Save Tag Manager Settings**. It’s live on every page straight away — no code to copy anywhere.',
      ] },
      { h: 'Events the website sends you', icon: '◎', items: [
        'The website already tells Tag Manager about **view_item**, **search**, **add_to_cart**, **add_to_wishlist**, **generate_lead** (an inquiry), **contact** and **sign_up**, using Google Analytics 4’s standard names.',
        'To use one, create a **Custom Event** trigger in Tag Manager with the exact event name, and attach it to your tag.',
        'For Google Ads, use **generate_lead** as your conversion — it fires when a customer sends an inquiry.',
      ] },
      { h: 'Check it’s working', icon: '✓', steps: [
        'In Tag Manager click **Preview**, enter your website address and click **Connect**.',
        'Tag Assistant opens your website and shows **Connected** with your container ID; browse and watch the events and tags appear.',
        'When it looks right, click **Submit → Publish** in Tag Manager — tags only reach the website after publishing.',
      ] },
      { h: 'Don’t double up', icon: '!', text: 'The Meta Pixel is already sent by the website (Admin › Meta Pixel). Don’t add it again as a tag inside Tag Manager, or every visit and inquiry is counted twice. The same goes for any Google tag pasted into the site elsewhere — keep everything in Tag Manager.' },
      { h: 'Switching it off', icon: '○', text: 'Turn the switch off and save: the Tag Manager code is removed from every page at once. Your Cookie and Privacy Policy pages update automatically.' },
    ],
    related: [['Meta Pixel', 'AdminMetaPixel.dc.html'], ['SEO', 'AdminSeo.dc.html']],
  },

  settings: {
    title: 'Settings',
    intro: 'Your business details, how customers can send inquiries (and who may use each channel), who sees prices, and your own password.',
    sections: [
      { h: 'Site Identity', icon: '✉', items: [
        '**Site Name** and **Support Email** appear in the footer and emails. The Support Email is your general address, shown to everyone.',
      ] },
      { h: 'Inquiry Channels — who can use each one', icon: '◐', items: [
        '**WhatsApp**, **Email** and **LINE** are the ways customers send you an inquiry — from the Inquiry Cart, the Inquire button on each piece and the Contact page.',
        'For each one choose **Who can use it**: **Everyone**; **Approved users only** — signed-in customers whose account you’ve approved, the same rule as prices; or **Off** — not offered anywhere (the number or ID stays saved).',
        'With **Approved users only**, guests and accounts waiting for approval see the channel locked, with a prompt to sign in or register. Its number, address or ID is never sent to their browser — not even hidden in the page.',
        'Your **WhatsApp number** is also the phone number in the website footer, on the Contact page and in emails, so it’s only shown to the people who may use WhatsApp. If **Social Media** shows everyone a WhatsApp link to the same number, the WhatsApp card warns you — that link would still give guests the number.',
        'If **Email for inquiries** is empty, inquiries go to the **Support Email**. A channel left empty isn’t offered.',
        'Keep at least one channel on, so customers can always reach you. The **Preview** shows what guests and approved users will see before you save.',
      ] },
      { h: 'Price Visibility — the one place for prices', icon: '$', items: [
        '**Show Prices to Everyone** — anyone can see prices.',
        '**Show Prices Only to Approved Users** — guests and accounts still waiting for approval see a “log in to view price” message instead.',
        '**Contact for Price** — no prices; shoppers are asked to inquire.',
        '**Hide Prices Entirely** — no prices anywhere.',
        'A single product can override this in its form (“Price Visibility”).',
      ] },
      { h: 'Your password', icon: '🔑', text: 'Changes your own admin login. Forgot it? Use “Forgot password” on the sign-in page.' },
    ],
    related: [['Social Media', 'AdminSocial.dc.html'], ['Product Types', 'AdminProductTypes.dc.html'], ['Roles', 'AdminRoles.dc.html']],
  },

  social: {
    title: 'Social Media',
    intro: 'The links to your Instagram, Facebook, WhatsApp channel and other pages — shown as icons in the footer of every page and as “Follow us” on the Contact page.',
    sections: [
      { h: 'Add a link', icon: '+', steps: [
        'Click **+ Add a link** and choose the platform (or **Other link** for anything else, like a blog).',
        'Paste the address of your page. For most platforms you can just type **@yourname** — it becomes the full link for you.',
        'Click **Save Social Links**. It’s on your website straight away.',
      ] },
      { h: 'Who can see them', icon: '◐', items: [
        '**Everyone** — every visitor.',
        '**Approved users only** — only signed-in customers whose account you’ve approved, the same rule as prices. Guests and accounts waiting for approval don’t see these links at all — not even hidden in the page.',
        '**Choose for each link** — set Everyone or Approved users only on each link, e.g. Instagram for everyone and a private WhatsApp group for approved customers.',
      ] },
      { h: 'Switching links on and off', icon: '◑', items: [
        'Each link has its own switch: off hides it from the website but keeps it here.',
        'The switch at the top hides every link at once.',
        '**Where** chooses the footer, the Contact page, or both.',
      ] },
      { h: 'Order and removing', icon: '⇅', text: 'Use the ↑ ↓ arrows to change the order — the website shows them in the same order. **Remove** deletes a link (you can **Undo** until you save). The Preview shows what guests and approved users will see before you save.' },
    ],
    tip: 'Links everyone can see are also given to Google as your business’s official profiles (on the home page, hidden from visitors), which can help them appear with your website in search results.',
    related: [['Settings', 'AdminSettings.dc.html'], ['User Approval', 'AdminUsers.dc.html'], ['Audit Reports', 'AdminAudit.dc.html']],
  },

  roles: {
    title: 'Roles',
    intro: 'Who on your team can open which admin pages.',
    sections: [
      { h: 'Reading the table', icon: '▦', items: [
        '**Full** — can open the page and make changes.',
        '**View** — can look but not change.',
        '**—** — no access; the page is hidden from that person’s menu.',
        'The card marked **You** is your own role.',
      ] },
      { h: 'Changing roles', icon: '⚙', text: 'Adding team members, changing someone’s role or what a role can open is done by your developer. A change takes effect on that person’s next page load.' },
    ],
    related: [['Audit Reports', 'AdminAudit.dc.html']],
  },

  audit: {
    title: 'Audit Reports',
    intro: 'A record of every change made in the admin panel — who did what, and when.',
    sections: [
      { h: 'Download a report', icon: '⇩', steps: [
        'Choose **Monthly**, **Yearly** or **Custom Range**.',
        'Pick the period.',
        'Click **Download CSV** — it opens in Excel or Google Sheets.',
      ] },
      { h: 'What’s recorded', icon: '☰', items: [
        'Product additions, edits, deletions and imports; price, discount and settings changes; category and attribute changes; account approvals; homepage edits.',
        'Each line shows the date, time, who did it, the action, what it affected and which page.',
      ] },
    ],
    related: [['Roles', 'AdminRoles.dc.html'], ['Dashboard', 'AdminDashboard.dc.html']],
  },
};
