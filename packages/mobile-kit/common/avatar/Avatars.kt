package com.effyshopping.mobile.kit.avatar

/**
 * A picture a person may be shown as (125): drivers and customers alike. Effy keeps only the [id]; [description] is what a
 * screen reader says - what is seen, never a guess at gender or background. A [retired] one is no longer offered, and whoever
 * has it keeps it.
 */
data class Avatar(val id: String, val description: String, val retired: Boolean = false)

/**
 * The one list both apps offer, in the order they are offered: the Kotlin twin of @effy/shared-types `avatars.ts`, held to it
 * (and both apps' pictures to it) by `avatars.test.ts`. A new avatar goes in here, for every app, 18 at a time so the crowd's
 * grid stays full (9 across, an even number of rows). A released id is permanent: never reused for, or redrawn as, another.
 */
val AVATARS: List<Avatar> = listOf(
    Avatar("m01", "Person with a blue cap and a blue polo shirt"),
    Avatar("w02", "Person with a black afro and an orange hi-vis vest"),
    Avatar("m18", "Person with a black quiff, square glasses and a blue striped top"),
    Avatar("w14", "Person with an orange beanie, long light brown hair and a blue jacket"),
    Avatar("t02", "Apple in a green T-shirt"),
    Avatar("n17", "Person with very short black hair, a hearing aid and black overalls"),
    Avatar("a14", "Parcel box in a green T-shirt"),
    Avatar("n12", "Person with short curly grey hair, round glasses and a blue scarf"),
    Avatar("w03", "Person with a blue hijab and a blue sweater"),
    Avatar("t08", "Takeaway coffee cup in a black jacket"),
    Avatar("m09", "Person with short black hair and a black hoodie"),
    Avatar("m04", "Person with a red quiff, stubble, round glasses and a green hoodie"),
    Avatar("a06", "Dog in a green cap and a green polo shirt"),
    Avatar("m14", "Person with side-parted grey hair and a yellow hi-vis vest"),
    Avatar("t14", "Mushroom in green overalls"),
    Avatar("w09", "Person with long wavy dark brown hair and a black jacket"),
    Avatar("w06", "Person with a green visor, a red ponytail and a green polo shirt"),
    Avatar("n02", "Person with chin-length brown hair and an orange hi-vis vest"),
    Avatar("a13", "Robot in an orange hi-vis vest"),
    Avatar("u01", "Paper shopping bag in a red T-shirt"),
    Avatar("n01", "Person with a green cap and a green polo shirt"),
    Avatar("m16", "Person with an orange bike helmet and a black jacket"),
    Avatar("m05", "Person with short curly black hair and a blue jacket"),
    Avatar("m21", "Person with a dark brown quiff, a beard and a red T-shirt"),
    Avatar("t06", "Orange in a blue T-shirt"),
    Avatar("a08", "Frog in a yellow raincoat"),
    Avatar("n03", "Person with short black locs and a blue hoodie"),
    Avatar("w13", "Person with long black hair, half up and a blue shirt"),
    Avatar("n15", "Person with a blue quiff and an orange hoodie"),
    Avatar("t11", "Slice of toast in a blue striped top"),
    Avatar("m19", "Person with side-parted brown hair and a red T-shirt"),
    Avatar("a04", "Panda in an orange T-shirt"),
    Avatar("m22", "Person with a red cap and a red T-shirt"),
    Avatar("w07", "Person with a black bob with a fringe and a purple hoodie"),
    Avatar("t03", "Avocado in an orange sweater"),
    Avatar("m15", "Person with black cornrows, a goatee and a purple roll-neck"),
    Avatar("n10", "Person with a black beanie and a cream hoodie"),
    Avatar("a03", "Bear in a blue cap and a blue polo shirt"),
    Avatar("w04", "Person with a blonde bob, round glasses and a green sweater"),
    Avatar("t16", "Pineapple in a blue hoodie"),
    Avatar("m08", "Person with short black locs and an orange T-shirt"),
    Avatar("n06", "Person with a purple pixie cut and a black jacket"),
    Avatar("a12", "Mouse in a pink striped top"),
    Avatar("m02", "Person with very short black hair, a beard and an orange hi-vis vest"),
    Avatar("t13", "Tin can in a red T-shirt"),
    Avatar("w17", "Person with a light blue bike helmet, a black ponytail and a yellow hi-vis vest"),
    Avatar("m17", "Person with a white kufi, a beard and a green shirt"),
    Avatar("n05", "Person with very short black hair, round glasses and a yellow sweater"),
    Avatar("a07", "Rabbit in a purple sweater"),
    Avatar("t09", "Cupcake in a light blue T-shirt"),
    Avatar("m11", "Person with a bald head, a moustache and blue overalls"),
    Avatar("w05", "Person with a black bun and blue overalls"),
    Avatar("n04", "Person with side-parted black hair, a headset and a black T-shirt"),
    Avatar("a11", "Lion in a green jacket"),
    Avatar("t05", "Tomato in blue overalls"),
    Avatar("m03", "Person with a blue turban, a full, long beard and a blue shirt"),
    Avatar("n13", "Person with a blue cap worn backwards, long wavy dark brown hair and a white T-shirt"),
    Avatar("m06", "Person with thinning white hair, a beard, thin glasses and a green sweater"),
    Avatar("m10", "Person with a green beanie, chin-length blonde hair, stubble and a cream jacket"),
    Avatar("t17", "Cheese wedge in a blue jacket"),
    Avatar("a10", "Tiger in a blue hoodie"),
    Avatar("m20", "Person with short blonde hair and a red T-shirt"),
    Avatar("w12", "Person with a green hijab, round glasses and an orange hi-vis vest"),
    Avatar("m07", "Person with side-parted dark brown hair, a moustache and a white shirt"),
    Avatar("t01", "Milk carton in a green hoodie"),
    Avatar("w08", "Person with black braids and an orange striped top"),
    Avatar("a02", "Fox in a green hoodie"),
    Avatar("n18", "Person with an orange cap, a dark brown ponytail and an orange hi-vis vest"),
    Avatar("w01", "Person with a blue cap, long dark brown hair and a blue polo shirt"),
    Avatar("t10", "Lemon in a purple sweater"),
    Avatar("n09", "Person with a black bob with a fringe, square glasses and a green roll-neck"),
    Avatar("w11", "Person with two black puffs and a green T-shirt"),
    Avatar("a01", "Koala in an orange hi-vis vest"),
    Avatar("m12", "Person with a black cap worn backwards, sunglasses and a green polo shirt"),
    Avatar("t04", "Ice-cream cone in a yellow T-shirt"),
    Avatar("m13", "Person with a black topknot, a beard and a black T-shirt"),
    Avatar("n16", "Person with two black buns, sunglasses and a blue jacket"),
    Avatar("n11", "Person with black cornrows, a hearing aid and a blue polo shirt"),
    Avatar("a05", "Cat in blue overalls"),
    Avatar("t12", "Honey jar in a black hoodie"),
    Avatar("w18", "Person with very short black hair and an orange hoodie"),
    Avatar("n08", "Person with a cream sun hat, a blonde bob and blue overalls"),
    Avatar("w10", "Person with a grey pixie cut, thin glasses and an orange scarf"),
    Avatar("w15", "Person with big dark brown curls and a pink roll-neck"),
    Avatar("t07", "Strawberry in a green striped top"),
    Avatar("a09", "Penguin in an orange scarf"),
    Avatar("n14", "Person with a green bike helmet and a yellow raincoat"),
    Avatar("w16", "Person with two brown buns and green overalls"),
    Avatar("n07", "Person with an orange headband, a black afro and a green striped top"),
    Avatar("t15", "Pear in a purple T-shirt"),
)

/** One this build has a picture for, or null: a newer server may name one it does not. */
fun knownAvatar(id: String?): Avatar? = AVATARS.firstOrNull { it.id == id }

/** Those offered for choosing now, in order. */
val OFFERED_AVATARS: List<Avatar> = AVATARS.filterNot { it.retired }

/**
 * The few whose ears, flaps, handles or corners reach past everyone else's shoulders: drawn this much smaller in the crowd, so
 * they stand clear of the circle behind the chosen one too. A fact about the pictures, so it lives beside them.
 */
internal val CROWD_SCALE: Map<String, Float> = mapOf("a14" to 0.86f, "u01" to 0.9f, "t10" to 0.9f, "t17" to 0.92f, "a02" to 0.92f)
