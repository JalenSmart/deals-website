// Product-name aliases only. General suffix stripping also changes brands such as Vans.
const regularNouns=`
adapter almond apple apricot avocado bag ball banana battery bean berry biscuit blade
blanket block blueberry book boot bottle bowl box brush bulb cable camera can candle
cap carrot carton cashew cereal charger cherry chip chocolate coaster coat comb
computer controller cookie cracker crayon cucumber cup curtain cushion diaper dish
doll dress earbud egg envelope filter fork frame game gift glove grape hat headphone
hoodie jacket jar jean juice keyboard laptop lemon lentil light lime marker mirror
monitor mug napkin necklace notebook nut onion orange oven pad pan pant paper peach
peanut pear pea pen pencil pepper phone pillow pizza plate plum pot pretzel printer
puzzle raspberry razor ribbon ring rug sandal scarf shelf shirt shoe skirt slipper
snack sneaker soap sock speaker sponge spoon sticker strawberry supplement sweater
tablet tissue toaster toothbrush towel toy tray vitamin walnut watch wipe wrench
`.trim().split(/\s+/);

const shoppingSingulars=new Map(regularNouns.map(noun=>[
  /[^aeiou]y$/.test(noun)?noun.slice(0,-1)+'ies':/(?:s|x|z|ch|sh)$/.test(noun)?noun+'es':noun+'s',noun
]));
for(const [plural,singular] of Object.entries({
  glasses:'glass',knives:'knife',leaves:'leaf',loaves:'loaf',mice:'mouse',
  potatoes:'potato',tomatoes:'tomato',scarves:'scarf',shelves:'shelf',
}))shoppingSingulars.set(plural,singular);

export function shoppingSingular(token:string):string|null {
  return shoppingSingulars.get(token.toLowerCase())??null;
}
