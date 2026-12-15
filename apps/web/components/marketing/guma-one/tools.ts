/**
 * Content for the six Guma One tool pages (/platform/<slug>).
 * Copy rule: describe only what ships today. Anything that needs the seller's own account, an
 * approval or a plan upgrade says so in `status`. No invented numbers or testimonials.
 */

export type ToolSlug = "kart" | "chat" | "pay" | "ship" | "store" | "grow";

/** live = works today · setup = works once the seller connects or is approved · plan = on higher plans · soon = built, being switched on */
export type Status = "live" | "setup" | "plan" | "soon";

export type Tool = {
  slug: ToolSlug;
  n: string;
  name: string;
  /** One-line promise used on cards and the page hero. */
  line: string;
  /** Page headline; "|" marks the line break (second line is highlighted). */
  title: string;
  intro: string;
  /** The manual way most SMEs work today, and what changes. */
  before: string[];
  after: string[];
  capabilities: { title: string; body: string; status: Status }[];
  steps: { title: string; body: string }[];
  /** How this tool feeds the others. */
  connects: { to: ToolSlug; body: string }[];
  faq: { q: string; a: string }[];
};

export const STATUS_LABEL: Record<Status, string> = {
  live: "Live",
  setup: "Needs setup",
  plan: "Higher plans",
  soon: "Rolling out",
};

export const TOOLS: Tool[] = [
  {
    slug: "kart",
    n: "01",
    name: "Kart",
    line: "Your shop, one link.",
    title: "Turn your posts|into a real online store.",
    intro:
      "Kart gives your business a branded mobile store and a checkout link for every post, chat or product. Buyers order in about a minute, with no app to install and no account to create.",
    before: [
      "Prices and stock live in your head, a notebook or a spreadsheet",
      "Every buyer asks “HM po?” and waits for you to reply",
      "Orders are scattered across chats, screenshots and comments",
      "No proper place to send buyers who want to browse",
    ],
    after: [
      "One catalog with prices, options and stock that every channel reads",
      "A shop link in your bio and a checkout link under every post",
      "Every order lands in one list with the buyer’s details",
      "A storefront that looks like your brand, not a template",
    ],
    capabilities: [
      { title: "Branded storefront", body: "Your logo, colours and a template you pick, on yourshop.guma.one.", status: "live" },
      { title: "Products with options", body: "Sizes, colours and other options, each with its own price and stock.", status: "live" },
      { title: "Checkout links", body: "A short link for a product, a bundle or a pre-filled cart. Paste it in a caption, a comment or a chat.", status: "live" },
      { title: "Guest checkout", body: "Buyers enter name, address and payment. No sign-up, no app.", status: "live" },
      { title: "Stock that keeps up", body: "Stock drops as orders come in, from the store, links and your POS alike.", status: "live" },
      { title: "AI product copy", body: "Upload a photo and get a title and description in English or Taglish to edit.", status: "live" },
    ],
    steps: [
      { title: "Add your products", body: "Photo, price, options, stock. The AI can draft the description." },
      { title: "Pick a look", body: "Choose a template and your brand colours. Preview it on a phone." },
      { title: "Share your link", body: "Put the shop link in your bio and checkout links under your posts." },
      { title: "Receive orders", body: "Each order arrives with the buyer, items, delivery and payment in one place." },
    ],
    connects: [
      { to: "chat", body: "The AI in Chat sends Kart checkout links with the right item already in the cart." },
      { to: "pay", body: "Every Kart checkout offers the payment methods you turned on." },
      { to: "store", body: "Your POS sells from the same products and stock." },
    ],
    faq: [
      { q: "Do my buyers need to download anything?", a: "No. Kart opens in any phone browser, including the in-app browsers of Facebook, Instagram and TikTok." },
      { q: "Can I use it if I only sell through chats?", a: "Yes. Many sellers never send buyers to the full store and only use checkout links in their chats." },
      { q: "How long does it take to set up?", a: "Most sellers add their first product and share a link in one sitting. Adding a big catalog takes longer." },
    ],
  },
  {
    slug: "chat",
    n: "02",
    name: "Chat",
    line: "Replies that close.",
    title: "Answer every buyer,|even when you’re busy.",
    intro:
      "Chat brings Messenger and Instagram messages into one inbox. The AI drafts replies with your real prices and stock, sends checkout links, and hands the chat to you when it needs a human.",
    before: [
      "Switching between Messenger, Instagram and comments all day",
      "Typing the same price and stock answers again and again",
      "Buyers who asked at night have moved on by morning",
      "Sending a price that’s out of date, or an item that just sold out",
    ],
    after: [
      "One inbox for every conversation, on your phone or laptop",
      "One-tap suggested replies that already know your catalog",
      "An AI that can reply and close on its own, within your rules",
      "Links that are checked against stock before they go out",
    ],
    capabilities: [
      { title: "Unified inbox", body: "Messenger and Instagram DMs in one list, with the buyer’s past orders beside the chat.", status: "setup" },
      { title: "Suggested replies", body: "The AI drafts two or three replies from your catalog. You tap one, edit it or ignore it.", status: "live" },
      { title: "AI closer", body: "On auto, the AI answers, checks stock and sends a pre-filled checkout link by itself.", status: "plan" },
      { title: "Stock guard", body: "A link is never sent for an option that’s sold out or short. The AI offers what’s in stock instead.", status: "live" },
      { title: "Human handoff", body: "Wholesale, complaints or anything unusual goes to you with a push notification.", status: "live" },
      { title: "You always win", body: "The AI goes quiet for 15 minutes in any chat you type in.", status: "live" },
      { title: "Comment-to-DM", body: "A buyer comments “mine” on a post and gets a private message with the link.", status: "setup" },
      { title: "Cart recovery", body: "A gentle reminder for buyers who opened a link and didn’t finish.", status: "live" },
    ],
    steps: [
      { title: "Connect your Page", body: "Link your Facebook Page and Instagram account in a few taps." },
      { title: "Set the rules", body: "Choose drafts only or auto replies, and what always goes to you." },
      { title: "Let it work", body: "The AI answers with real prices and stock and sends links." },
      { title: "Step in any time", body: "Type in any chat and the AI steps back." },
    ],
    connects: [
      { to: "kart", body: "Links the AI sends are Kart checkout links, ready to pay." },
      { to: "pay", body: "Buyers who stall on paying online can be offered COD in the same chat." },
      { to: "grow", body: "Chat history builds the customer list your broadcasts use." },
    ],
    faq: [
      { q: "Will buyers know they’re talking to an AI?", a: "The AI writes in your shop’s voice and hands off when it should. You decide how much it handles." },
      { q: "What if it gets something wrong?", a: "It only quotes prices and stock from your catalog, and it can’t give discounts you didn’t set. You can see every message it sent." },
      { q: "Do I need a Facebook Page?", a: "Yes, for the inbox and auto replies. Without one you can still share checkout links manually." },
    ],
  },
  {
    slug: "pay",
    n: "03",
    name: "Pay",
    line: "GCash, Maya, COD.",
    title: "Get paid the way|Filipinos actually pay.",
    intro:
      "Pay lets buyers pay by GCash, Maya, bank transfer or cash on delivery. They upload their receipt, the AI pre-checks it, and you confirm with one tap. Card and e-wallet payments through PayMongo switch on once your account is approved.",
    before: [
      "Matching screenshots to orders by scrolling through chats",
      "Missing a payment, or shipping one that never arrived",
      "COD buyers who never pick up the parcel",
      "No clear record of who paid what, and when",
    ],
    after: [
      "Every receipt is attached to its order",
      "The AI flags receipts that don’t match the amount or look edited",
      "You confirm payments in one tap, from one list",
      "A clean payment record for every order",
    ],
    capabilities: [
      { title: "E-wallet & bank transfer", body: "Show your GCash, Maya or bank QR at checkout. Buyers pay and upload the receipt.", status: "live" },
      { title: "Receipt pre-check", body: "The AI reads the screenshot and flags a wrong amount, a wrong name or signs of editing. You still decide.", status: "live" },
      { title: "One-tap confirm", body: "Approve or reject a payment from the order. The buyer is told either way.", status: "live" },
      { title: "Cash on delivery", body: "Offer COD at checkout, or switch it off. Your minimum order still applies.", status: "live" },
      { title: "Switch to COD", body: "When a buyer stalls on paying online, the chat can offer COD instead, after checking the item is still in stock.", status: "live" },
      { title: "PayMongo cards & e-wallets", body: "Automatic payment confirmation for cards, GCash and Maya once PayMongo approves your account.", status: "setup" },
    ],
    steps: [
      { title: "Add your accounts", body: "Upload your GCash, Maya or bank QR codes." },
      { title: "Choose what you accept", body: "E-wallets, bank transfer, COD, or all of them." },
      { title: "Buyers pay at checkout", body: "They scan, pay and attach the receipt in the same flow." },
      { title: "You confirm", body: "Check the AI’s note and tap Confirm. The order moves to packing." },
    ],
    connects: [
      { to: "kart", body: "Payment options show on every Kart checkout." },
      { to: "ship", body: "Confirmed orders are ready to book a rider or print a waybill." },
      { to: "store", body: "Your POS records cash, e-wallet and split payments the same way." },
    ],
    faq: [
      { q: "Does Guma One hold my money?", a: "No. With e-wallets and bank transfer the buyer pays you directly. With PayMongo, payouts go to your PayMongo account." },
      { q: "Can the AI confirm payments by itself?", a: "No. It only pre-checks the receipt. A person always confirms, because a fake receipt is a real risk." },
      { q: "Are there payment fees?", a: "Direct e-wallet and bank payments carry no Guma One fee. PayMongo charges its own published rates." },
    ],
  },
  {
    slug: "ship",
    n: "04",
    name: "Ship",
    line: "Quotes to doorstep.",
    title: "From packed to delivered,|without the back-and-forth.",
    intro:
      "Ship shows buyers the delivery fee at checkout, lets you book a rider from the order, and gives every parcel a tracking link the buyer can open themselves.",
    before: [
      "Copying addresses into a courier app by hand",
      "Guessing the delivery fee, then losing money on it",
      "Buyers messaging “nasaan na po?” several times a day",
      "No record of which parcel went where",
    ],
    after: [
      "Delivery fees calculated at checkout from the buyer’s address",
      "Rider booking straight from the order",
      "A tracking link that answers “nasaan na po?” for you",
      "Waybill numbers stored with every order",
    ],
    capabilities: [
      { title: "Fees at checkout", body: "Buyers see the delivery fee before they pay. Set a free-delivery minimum that always wins.", status: "live" },
      { title: "Book a rider", body: "Compare and book Lalamove, Grab or BayanGo from the order, with the address already filled in. BayanGo where it operates.", status: "setup" },
      { title: "Pickup option", body: "Let buyers collect from your store or a meet-up point.", status: "live" },
      { title: "Waybills", body: "Add the courier and waybill number to any order.", status: "live" },
      { title: "Public tracking link", body: "A link the buyer opens to see where their parcel is, with no login.", status: "live" },
      { title: "Automatic tracking updates", body: "Courier status updates pulled into the order as the parcel moves.", status: "setup" },
    ],
    steps: [
      { title: "Set your delivery zones", body: "Choose couriers, zones and your free-delivery minimum." },
      { title: "Buyer sees the fee", body: "Checkout adds the right fee for their address." },
      { title: "Book or add a waybill", body: "Book a rider, or type the waybill for courier parcels." },
      { title: "Buyer tracks it", body: "They get the tracking link and stop asking where it is." },
    ],
    connects: [
      { to: "pay", body: "Only confirmed or COD orders reach the shipping queue." },
      { to: "chat", body: "The AI can quote delivery fees inside a conversation." },
      { to: "grow", body: "BayanGo deliveries trigger a review request." },
    ],
    faq: [
      { q: "Which couriers can I use?", a: "Same-day rider services for metro deliveries, and any courier for parcels: you add the waybill number." },
      { q: "Who pays for delivery?", a: "You choose. Pass the fee to the buyer, absorb it, or offer free delivery above an amount." },
      { q: "Does the buyer need an account to track?", a: "No. The tracking link opens for anyone who has it." },
    ],
  },
  {
    slug: "store",
    n: "05",
    name: "Store",
    line: "A POS that stays on.",
    title: "A cloud POS for|your physical counter.",
    intro:
      "Store is a point-of-sale for your shop, stall or pop-up. It runs on a tablet, phone or laptop, keeps selling when the signal drops, and shares products and stock with your online shop.",
    before: [
      "A separate cash register that doesn’t know your online stock",
      "Selling the last piece in-store and online at the same time",
      "Counting the drawer by hand at closing",
      "Manual Senior and PWD discount computations",
    ],
    after: [
      "One stock count for the counter and online",
      "Shifts with opening cash, closing counts and readings",
      "Discounts applied correctly, every time",
      "Sales keep going offline and sync later",
    ],
    capabilities: [
      { title: "Fast checkout", body: "Search, tap or scan a barcode. Hold a sale and come back to it.", status: "live" },
      { title: "Split tender", body: "Part cash, part GCash, part card, on one receipt.", status: "live" },
      { title: "Senior & PWD discount", body: "The 20% discount for the sale, with the ID number recorded (VAT-exempt if you’re VAT-registered).", status: "live" },
      { title: "Receipts", body: "Print on 58 mm or 80 mm thermal printers, or send by SMS or email.", status: "live" },
      { title: "Shifts & readings", body: "Open and close shifts with cash counts and X and Z readings.", status: "live" },
      { title: "Returns & refunds", body: "Return items against the original sale, and stock goes back.", status: "live" },
      { title: "Offline mode", body: "Keep selling without internet. Sales sync when you’re back online.", status: "live" },
      { title: "BIR-ready numbering", body: "Official receipt numbering, switched on once your accountant signs off.", status: "setup" },
    ],
    steps: [
      { title: "Open the POS", body: "Sign in on any device with a browser. Add it to the home screen." },
      { title: "Start a shift", body: "Enter your opening cash." },
      { title: "Sell", body: "Scan or tap items, take payment, print or send the receipt." },
      { title: "Close out", body: "Count the drawer and get your Z reading." },
    ],
    connects: [
      { to: "kart", body: "The POS sells from the same products and stock as your online store." },
      { to: "pay", body: "E-wallet and card payments are recorded alongside online ones." },
      { to: "grow", body: "Suki loyalty at the counter links walk-in buyers to your customer list." },
    ],
    faq: [
      { q: "What hardware do I need?", a: "Any phone, tablet or laptop with a modern browser. A thermal printer and barcode scanner are optional." },
      { q: "What happens if the internet goes down?", a: "The POS keeps working and stores sales on the device, then syncs them when the connection is back." },
      { q: "Is it BIR accredited?", a: "Receipt numbering is ready, but registration is done with your accountant. We don’t switch it on until they sign off." },
    ],
  },
  {
    slug: "grow",
    n: "06",
    name: "Grow",
    line: "Marketing on autopilot, with you at the wheel.",
    title: "Bring buyers back,|without becoming a marketer.",
    intro:
      "Grow turns your orders and chats into a customer list, groups it into segments, and helps you send the right message at the right time: payday promos, restock alerts and review requests.",
    before: [
      "No list of your customers outside your chat history",
      "Posting promos and hoping the right people see them",
      "Writing every caption and announcement from scratch",
      "Asking for reviews only when you remember",
    ],
    after: [
      "A customer list built from every order and conversation",
      "Segments like “bought twice”, “hasn’t ordered in 60 days” or “big spenders”",
      "AI-drafted captions and broadcasts you edit and approve",
      "Review requests sent automatically after BayanGo deliveries",
    ],
    capabilities: [
      { title: "Customer list", body: "Every buyer from your orders and chats in one place, with their history.", status: "live" },
      { title: "Segments", body: "Group customers by what they bought, how often and how recently.", status: "live" },
      { title: "Payday broadcasts", body: "Schedule a promo for the 15th and 30th to the segments you choose.", status: "plan" },
      { title: "AI copy", body: "Captions, product descriptions and broadcast messages drafted for you to approve.", status: "live" },
      { title: "Review requests", body: "Two hours after a BayanGo delivery, the buyer gets a short request to rate their order on Messenger or WhatsApp.", status: "live" },
      { title: "AI Studio: captions", body: "Describe a promo and get Taglish captions and hashtags for Facebook, Instagram and TikTok to copy and post.", status: "live" },
      { title: "AI Studio: product photos", body: "Turn a plain product photo into clean, styled shots for listings and posts.", status: "soon" },
      { title: "AI Studio: video ads", body: "Short vertical video ads made from your product photos, with an optional voice-over. You download and post them.", status: "soon" },
      { title: "Branded packaging", body: "Order boxes and mailers with your logo from Printair, straight from your dashboard.", status: "live" },
    ],
    steps: [
      { title: "Sell as usual", body: "Every order and chat adds to your customer list." },
      { title: "Pick a segment", body: "Choose who should hear about a promo or restock." },
      { title: "Draft with AI", body: "Get a message in your voice. Edit it and approve it." },
      { title: "Send or schedule", body: "Send now or on payday. Nothing goes out without your OK." },
    ],
    connects: [
      { to: "chat", body: "Broadcasts land in buyers’ chats, where the AI can follow up." },
      { to: "kart", body: "Every message carries a checkout link." },
      { to: "ship", body: "BayanGo deliveries trigger the review request." },
    ],
    faq: [
      { q: "Will this spam my customers?", a: "No. You choose every segment and approve every message, and buyers can opt out." },
      { q: "Do I need to be good at marketing?", a: "No. The AI drafts the words. You just decide who gets them and when." },
      { q: "Where do the customers come from?", a: "Only from your own orders, chats and POS sales. We don’t buy or share lists." },
    ],
  },
];

export function getTool(slug: string): Tool | undefined {
  return TOOLS.find((t) => t.slug === slug);
}
