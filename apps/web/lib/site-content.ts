export const company = {
  name: "Guma One Technologies",
  product: "Guma One",
  email: "hello@guma.one",
  support: "support@guma.one",
  privacy: "privacy@guma.one",
  /** Placeholder phone — replace with the real business line when available. */
  phone: "",
  address: "Porac, Pampanga, Philippines",
  /** Explicit pending state — do not invent SEC/TIN numbers. */
  registry: "SEC & BIR registration pending — legal entity details will be published here when issued.",
};

export const footerLinks = {
  product: [
    { label: "Features", href: "/#features" },
    { label: "How it works", href: "/#how-it-works" },
    { label: "Pricing", href: "/pricing" },
    { label: "Demo shop", href: "/model" },
    { label: "Model store", href: "/model" },
  ],
  sellers: [
    { label: "Seller dashboard", href: `${process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3001"}` },
    { label: "Seller login", href: `${process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3001"}/login` },
    { label: "Start free", href: `${process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3001"}/signup` },
    { label: "Seller guide", href: "/help/sellers" },
    { label: "Help center", href: "/help" },
    { label: "FAQs", href: "/faq" },
    { label: "System status", href: "/status" },
  ],
  company: [
    { label: "About", href: "/about" },
    { label: "Contact", href: "/contact" },
    { label: "Careers", href: "/careers" },
    { label: "Blog", href: "/blog" },
  ],
  legal: [
    { label: "Privacy", href: "/privacy" },
    { label: "Terms", href: "/terms" },
    { label: "Refunds", href: "/refunds" },
    { label: "Data privacy (DPA)", href: "/privacy#dpa" },
  ],
};

export const faqCategories = [
  {
    id: "getting-started",
    title: "Getting started",
    items: [
      {
        q: "What is GumaKart?",
        a: "GumaKart is a shop link for Filipino social sellers. You list your products once and share one link on Facebook, Instagram, TikTok or Messenger. Buyers open it on their phone, order, and pay with GCash, Maya or cash on delivery, so orders stop getting buried in chats.",
      },
      {
        q: "Who is GumaKart for?",
        a: "Home-based sellers, food makers, resellers, beauty brands and any small business in the Philippines that takes orders through posts, comments or chat.",
      },
      {
        q: "How do I set up my shop?",
        a: "Sign up with your email, name your shop, add your first product, and add your GCash, Maya or bank details such as GoTyme (or turn on cash on delivery). Then paste your shop link in your bio and posts.",
      },
      {
        q: "Do I need a website or coding skills?",
        a: "No. Your shop is ready at kart.guma.one/yourshop as soon as you add a product. There is nothing to install or build.",
      },
    ],
  },
  {
    id: "payments",
    title: "Payments & pricing",
    items: [
      {
        q: "What payment methods can my buyers use?",
        a: "Buyers pay you directly by GCash, Maya, GoTyme or another bank transfer, then you check their proof and confirm in your seller console. You can also offer cash on delivery. Card and QRPh payments through PayMongo are being rolled out to shops in stages.",
      },
      {
        q: "How much does GumaKart cost?",
        a: "It is free to start. Paid plans are being priced with our pilot sellers, and we will tell you before anything changes.",
      },
      {
        q: "When do I receive my money?",
        a: "When buyers pay by GCash, Maya or bank transfer, the money goes straight to your own account. GumaKart never holds it. For card or QRPh payments through PayMongo, payouts follow PayMongo's schedule.",
      },
      {
        q: "Is there a contract or lock-in period?",
        a: "No. You can stop anytime, and your products and customer list stay yours.",
      },
    ],
  },
  {
    id: "delivery",
    title: "Orders & delivery",
    items: [
      {
        q: "How does delivery work?",
        a: "You set your delivery fee and choose how to deliver. Coming soon, GumaKart books the rider for you once an order is paid: a BayanGo rider first, then Lalamove or Grab if BayanGo can't take it, and the buyer follows it on the same order page. Until then, assign your own rider from the order screen.",
      },
      {
        q: "Can buyers order without creating an account?",
        a: "Yes. Checkout only asks for a name, mobile number and address. Buyers who want to can keep all their orders in one place with Guma ID.",
      },
      {
        q: "Do you support pickup?",
        a: "Yes. You can offer pickup at your store alongside delivery.",
      },
    ],
  },
  {
    id: "ai",
    title: "AI & social media",
    items: [
      {
        q: "What does the AI Content Studio do?",
        a: "It drafts captions, product descriptions and short video scripts in English, Filipino or Taglish, with your shop link included. You review every draft before you post it. AI features are being turned on for shops in stages.",
      },
      {
        q: "How do shop links work on social media?",
        a: "Paste your shop or product link in a post, reel, story or reply. Buyers who tap it land on your shop, not in your inbox. You can also copy a link that tracks which app each sale came from.",
      },
      {
        q: "Does GumaKart work with Facebook Shops and TikTok Shop?",
        a: "Your GumaKart link works anywhere you can share a link, including Facebook, Instagram and TikTok bios and posts. GumaKart is not connected to the Facebook Shops or TikTok Shop checkouts; orders and payments happen on your GumaKart shop.",
      },
    ],
  },
  {
    id: "trust",
    title: "Trust & privacy",
    items: [
      {
        q: "How does GumaKart handle personal data?",
        a: "We follow the Data Privacy Act of 2012 (RA 10173) and the Internet Transactions Act (RA 11967). Our Privacy Policy explains what we collect, why, and how to ask for your data or have it deleted.",
      },
      {
        q: "Is my buyers' data secure?",
        a: "Data is encrypted in transit and at rest, and seller accounts can be protected with two-step sign-in. Card payments are handled by PayMongo, so GumaKart never stores card numbers.",
      },
      {
        q: "Where is data stored?",
        a: "In a managed PostgreSQL database on Neon, with the app served through Cloudflare.",
      },
    ],
  },
];
