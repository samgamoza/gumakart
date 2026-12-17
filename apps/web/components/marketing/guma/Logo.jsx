'use client';
// GumaKart logo (white wordmark, for this landing's dark background). The Guma One logo is no
// longer used anywhere in GumaKart.
const LOGO_URL = '/brand/gumakart-logo-white.png';

export default function Logo({ className = 'text-2xl' }) {
  return (
    <img
      src={LOGO_URL}
      alt="GumaKart"
      width={1000}
      height={246}
      className={`w-auto ${className}`}
      draggable={false}
    />
  );
}
