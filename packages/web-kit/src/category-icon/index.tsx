// A category's glyph (101): the staff-chosen key from CATEGORY_ICONS as its Lucide icon. One map for
// back-office, shop-web and customer-web; static imports, so a bundle carries only these icons.
import type { LucideIcon, LucideProps } from "lucide-react"
import {
  Apple,
  Baby,
  Bath,
  Bed,
  Beef,
  Beer,
  Bike,
  Cable,
  Candy,
  Car,
  Carrot,
  Citrus,
  Coffee,
  Cookie,
  CookingPot,
  Croissant,
  CupSoda,
  Drill,
  Dumbbell,
  Egg,
  Fish,
  Flower2,
  Footprints,
  Gamepad2,
  Gift,
  Hammer,
  Headphones,
  HeartPulse,
  IceCreamCone,
  Lamp,
  Laptop,
  Leaf,
  Milk,
  Notebook,
  Package,
  Paintbrush,
  PartyPopper,
  PawPrint,
  Pencil,
  Pill,
  Sandwich,
  ScrollText,
  Shirt,
  ShoppingBasket,
  Smartphone,
  Snowflake,
  Sofa,
  Soup,
  Sparkles,
  SprayCan,
  Sprout,
  Tent,
  ToyBrick,
  Tv,
  Utensils,
  WashingMachine,
  Watch,
  Wheat,
  Wine,
  Wrench,
} from "lucide-react"

import { CATEGORY_ICON_FALLBACK, type CategoryIcon } from "@effy/shared-types"

export const CATEGORY_ICON_COMPONENTS: Record<CategoryIcon, LucideIcon> = {
  "apple": Apple,
  "baby": Baby,
  "bath": Bath,
  "bed": Bed,
  "beef": Beef,
  "beer": Beer,
  "bike": Bike,
  "cable": Cable,
  "candy": Candy,
  "car": Car,
  "carrot": Carrot,
  "citrus": Citrus,
  "coffee": Coffee,
  "cookie": Cookie,
  "cooking-pot": CookingPot,
  "croissant": Croissant,
  "cup-soda": CupSoda,
  "drill": Drill,
  "dumbbell": Dumbbell,
  "egg": Egg,
  "fish": Fish,
  "flower-2": Flower2,
  "footprints": Footprints,
  "gamepad-2": Gamepad2,
  "gift": Gift,
  "hammer": Hammer,
  "headphones": Headphones,
  "heart-pulse": HeartPulse,
  "ice-cream-cone": IceCreamCone,
  "lamp": Lamp,
  "laptop": Laptop,
  "leaf": Leaf,
  "milk": Milk,
  "notebook": Notebook,
  "package": Package,
  "paintbrush": Paintbrush,
  "party-popper": PartyPopper,
  "paw-print": PawPrint,
  "pencil": Pencil,
  "pill": Pill,
  "sandwich": Sandwich,
  "scroll-text": ScrollText,
  "shirt": Shirt,
  "shopping-basket": ShoppingBasket,
  "smartphone": Smartphone,
  "snowflake": Snowflake,
  "sofa": Sofa,
  "soup": Soup,
  "sparkles": Sparkles,
  "spray-can": SprayCan,
  "sprout": Sprout,
  "tent": Tent,
  "toy-brick": ToyBrick,
  "tv": Tv,
  "utensils": Utensils,
  "washing-machine": WashingMachine,
  "watch": Watch,
  "wheat": Wheat,
  "wine": Wine,
  "wrench": Wrench,
}

export function categoryIconComponent(key: CategoryIcon | null | undefined): LucideIcon {
  return CATEGORY_ICON_COMPONENTS[key ?? CATEGORY_ICON_FALLBACK] ?? CATEGORY_ICON_COMPONENTS[CATEGORY_ICON_FALLBACK]
}

/** The glyph, decorative (the category's name is always written beside it). */
export function CategoryGlyph({ icon, ...props }: { icon: CategoryIcon | null | undefined } & LucideProps) {
  const Icon = categoryIconComponent(icon)
  return <Icon aria-hidden {...props} />
}

/**
 * 126: a home hero slide's glyph as the element `HomeHeroPoster` takes (`glyph`): fills its box, takes the ink by
 * `currentColor`. Render it where the icon set is cheap - on the server (customer-web) or in back-office - never inside the
 * poster, or every icon ships to the website's Home.
 */
export function HomeHeroGlyph({ glyph }: { glyph: CategoryIcon | null | undefined }) {
  const Icon = categoryIconComponent(glyph)
  return <Icon size="100%" strokeWidth={1.75} />
}
