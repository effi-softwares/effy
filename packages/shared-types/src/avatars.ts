// The pictures a person may be shown as (125) - drivers and customers alike: ONE list, offered whole in both apps, in the
// order they are offered (the avatar kit's `order`). A new avatar goes into this list, for every app. The person chooses;
// Effy stores the id and nothing else (no gender). A released id is permanent: never reused for, or redrawn as, somebody
// else. Retire one with `retired`: it is no longer offered, and whoever has it keeps it. The words are what a screen reader
// says: what is seen, never a guess at gender or background. Its one Kotlin twin (mobile-kit `Avatars.kt`), both apps'
// pictures and both apps' defaults are held to this file by avatars.test.ts.
export interface Avatar {
  id: string
  description: string
  retired?: true
}

/** The crowd is a grid of 9 across; its rows must be even in number, or the half step breaks where it wraps: 90 = 9 x 10. Add 18 at a time. */
export const AVATARS: readonly Avatar[] = [
  { id: "m01", description: "Person with a blue cap and a blue polo shirt" },
  { id: "w02", description: "Person with a black afro and an orange hi-vis vest" },
  { id: "m18", description: "Person with a black quiff, square glasses and a blue striped top" },
  { id: "w14", description: "Person with an orange beanie, long light brown hair and a blue jacket" },
  { id: "t02", description: "Apple in a green T-shirt" },
  { id: "n17", description: "Person with very short black hair, a hearing aid and black overalls" },
  { id: "a14", description: "Parcel box in a green T-shirt" },
  { id: "n12", description: "Person with short curly grey hair, round glasses and a blue scarf" },
  { id: "w03", description: "Person with a blue hijab and a blue sweater" },
  { id: "t08", description: "Takeaway coffee cup in a black jacket" },
  { id: "m09", description: "Person with short black hair and a black hoodie" },
  { id: "m04", description: "Person with a red quiff, stubble, round glasses and a green hoodie" },
  { id: "a06", description: "Dog in a green cap and a green polo shirt" },
  { id: "m14", description: "Person with side-parted grey hair and a yellow hi-vis vest" },
  { id: "t14", description: "Mushroom in green overalls" },
  { id: "w09", description: "Person with long wavy dark brown hair and a black jacket" },
  { id: "w06", description: "Person with a green visor, a red ponytail and a green polo shirt" },
  { id: "n02", description: "Person with chin-length brown hair and an orange hi-vis vest" },
  { id: "a13", description: "Robot in an orange hi-vis vest" },
  { id: "u01", description: "Paper shopping bag in a red T-shirt" },
  { id: "n01", description: "Person with a green cap and a green polo shirt" },
  { id: "m16", description: "Person with an orange bike helmet and a black jacket" },
  { id: "m05", description: "Person with short curly black hair and a blue jacket" },
  { id: "m21", description: "Person with a dark brown quiff, a beard and a red T-shirt" },
  { id: "t06", description: "Orange in a blue T-shirt" },
  { id: "a08", description: "Frog in a yellow raincoat" },
  { id: "n03", description: "Person with short black locs and a blue hoodie" },
  { id: "w13", description: "Person with long black hair, half up and a blue shirt" },
  { id: "n15", description: "Person with a blue quiff and an orange hoodie" },
  { id: "t11", description: "Slice of toast in a blue striped top" },
  { id: "m19", description: "Person with side-parted brown hair and a red T-shirt" },
  { id: "a04", description: "Panda in an orange T-shirt" },
  { id: "m22", description: "Person with a red cap and a red T-shirt" },
  { id: "w07", description: "Person with a black bob with a fringe and a purple hoodie" },
  { id: "t03", description: "Avocado in an orange sweater" },
  { id: "m15", description: "Person with black cornrows, a goatee and a purple roll-neck" },
  { id: "n10", description: "Person with a black beanie and a cream hoodie" },
  { id: "a03", description: "Bear in a blue cap and a blue polo shirt" },
  { id: "w04", description: "Person with a blonde bob, round glasses and a green sweater" },
  { id: "t16", description: "Pineapple in a blue hoodie" },
  { id: "m08", description: "Person with short black locs and an orange T-shirt" },
  { id: "n06", description: "Person with a purple pixie cut and a black jacket" },
  { id: "a12", description: "Mouse in a pink striped top" },
  { id: "m02", description: "Person with very short black hair, a beard and an orange hi-vis vest" },
  { id: "t13", description: "Tin can in a red T-shirt" },
  { id: "w17", description: "Person with a light blue bike helmet, a black ponytail and a yellow hi-vis vest" },
  { id: "m17", description: "Person with a white kufi, a beard and a green shirt" },
  { id: "n05", description: "Person with very short black hair, round glasses and a yellow sweater" },
  { id: "a07", description: "Rabbit in a purple sweater" },
  { id: "t09", description: "Cupcake in a light blue T-shirt" },
  { id: "m11", description: "Person with a bald head, a moustache and blue overalls" },
  { id: "w05", description: "Person with a black bun and blue overalls" },
  { id: "n04", description: "Person with side-parted black hair, a headset and a black T-shirt" },
  { id: "a11", description: "Lion in a green jacket" },
  { id: "t05", description: "Tomato in blue overalls" },
  { id: "m03", description: "Person with a blue turban, a full, long beard and a blue shirt" },
  { id: "n13", description: "Person with a blue cap worn backwards, long wavy dark brown hair and a white T-shirt" },
  { id: "m06", description: "Person with thinning white hair, a beard, thin glasses and a green sweater" },
  { id: "m10", description: "Person with a green beanie, chin-length blonde hair, stubble and a cream jacket" },
  { id: "t17", description: "Cheese wedge in a blue jacket" },
  { id: "a10", description: "Tiger in a blue hoodie" },
  { id: "m20", description: "Person with short blonde hair and a red T-shirt" },
  { id: "w12", description: "Person with a green hijab, round glasses and an orange hi-vis vest" },
  { id: "m07", description: "Person with side-parted dark brown hair, a moustache and a white shirt" },
  { id: "t01", description: "Milk carton in a green hoodie" },
  { id: "w08", description: "Person with black braids and an orange striped top" },
  { id: "a02", description: "Fox in a green hoodie" },
  { id: "n18", description: "Person with an orange cap, a dark brown ponytail and an orange hi-vis vest" },
  { id: "w01", description: "Person with a blue cap, long dark brown hair and a blue polo shirt" },
  { id: "t10", description: "Lemon in a purple sweater" },
  { id: "n09", description: "Person with a black bob with a fringe, square glasses and a green roll-neck" },
  { id: "w11", description: "Person with two black puffs and a green T-shirt" },
  { id: "a01", description: "Koala in an orange hi-vis vest" },
  { id: "m12", description: "Person with a black cap worn backwards, sunglasses and a green polo shirt" },
  { id: "t04", description: "Ice-cream cone in a yellow T-shirt" },
  { id: "m13", description: "Person with a black topknot, a beard and a black T-shirt" },
  { id: "n16", description: "Person with two black buns, sunglasses and a blue jacket" },
  { id: "n11", description: "Person with black cornrows, a hearing aid and a blue polo shirt" },
  { id: "a05", description: "Cat in blue overalls" },
  { id: "t12", description: "Honey jar in a black hoodie" },
  { id: "w18", description: "Person with very short black hair and an orange hoodie" },
  { id: "n08", description: "Person with a cream sun hat, a blonde bob and blue overalls" },
  { id: "w10", description: "Person with a grey pixie cut, thin glasses and an orange scarf" },
  { id: "w15", description: "Person with big dark brown curls and a pink roll-neck" },
  { id: "t07", description: "Strawberry in a green striped top" },
  { id: "a09", description: "Penguin in an orange scarf" },
  { id: "n14", description: "Person with a green bike helmet and a yellow raincoat" },
  { id: "w16", description: "Person with two brown buns and green overalls" },
  { id: "n07", description: "Person with an orange headband, a black afro and a green striped top" },
  { id: "t15", description: "Pear in a purple T-shirt" },
]

/** May this be chosen now? */
export function isOfferedAvatar(id: unknown): id is string {
  return typeof id === "string" && AVATARS.some((a) => a.id === id && !a.retired)
}

/** Who a driver is shown as until they choose: the parcel box. On the list; showing it is not choosing it. */
export const DRIVER_DEFAULT_AVATAR = "a14"

/** Who a customer is shown as until they choose: the paper shopping bag. On the list; never stored until chosen. */
export const CUSTOMER_DEFAULT_AVATAR = "u01"
