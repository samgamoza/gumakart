"use client";

import { FormEvent, useState } from "react";
import type { DemoTenant } from "@/lib/demo-data";

// No built-in testimonial: a made-up quote on a real shop would be fake proof.

export function FurnishNewsletter({ tenant }: { tenant: DemoTenant }) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitted(true);
  }

  return (
    <section className="furnish-newsletter" id="newsletter">
      <div className="furnish-container">
        <h2 className="furnish-section-title">Subscribe to our Newsletter</h2>
        <p className="furnish-section-lead mx-auto">
          Get new arrivals, styling tips, and exclusive offers from {tenant.name}.
        </p>
        {submitted ? (
          <p className="mt-6 text-[var(--furnish-secondary)]">Thanks for subscribing!</p>
        ) : (
          <form onSubmit={handleSubmit}>
            <input
              type="email"
              placeholder="Enter your email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              aria-label="Email address"
            />
            <button type="submit" className="furnish-btn">
              Subscribe
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
