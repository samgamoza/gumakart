"use client"

import { Zap } from "lucide-react"
import type { Product } from "@/lib/store-data"
import { deals } from "@/lib/store-data"
import { ProductCard } from "@/components/v0-store/product-card"


export function TodaysDeals({
  items = deals,
  onAdd,
}: {
  items?: Product[]
  onAdd?: (product: Product) => void
}) {
  if (items.length === 0) return null

  return (
    <section className="bg-primary/5 py-10">
      <div className="mx-auto max-w-6xl px-4">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Zap className="size-5 fill-current" />
            </span>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Deals
              </h2>
              <p className="text-sm text-muted-foreground">Marked-down prices from this shop</p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {items.map((p) => (
            <ProductCard key={p.id} product={p} onAdd={onAdd} />
          ))}
        </div>
      </div>
    </section>
  )
}
