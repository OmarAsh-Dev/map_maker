/*
 * Place icons copied from Lucide (https://github.com/lucide-icons/lucide),
 * release tag 0.577.0. All paths use Lucide's 24x24 viewBox and are stroked
 * with stroke-width 2, round linecap and round linejoin. <rect> and <circle>
 * primitives are converted to equivalent SVG path data for Path2D rendering.
 *
 * ISC License
 *
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part
 * of Feather (MIT). All other copyright (c) for Lucide are held by Lucide
 * Contributors 2026.
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * ---
 *
 * The MIT License (MIT) (for portions derived from Feather)
 *
 * Copyright (c) 2013-2026 Cole Bemis
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

export const ICON_NAMES = [
  'hotel',
  'hospital',
  'pharmacy',
  'shop',
  'mall',
  'restaurant',
  'cafe',
  'school',
  'university',
  'museum',
  'mosque',
  'church',
  'park',
  'beach',
  'airport',
  'train',
  'bus',
  'metro',
  'parking',
  'fuel',
  'bank',
  'office',
  'home',
  'stadium',
  'gym',
  'viewpoint',
  'star',
  'heart',
  'flag',
  'info',
] as const

export type IconName = (typeof ICON_NAMES)[number]

export const ICONS: Record<IconName, { label: string; svg: string[] }> = {
  // Lucide: hotel
  hotel: {
    label: 'Hotel',
    svg: [
      'M10 22v-6.57',
      'M12 11h.01',
      'M12 7h.01',
      'M14 15.43V22',
      'M15 16a5 5 0 0 0-6 0',
      'M16 11h.01',
      'M16 7h.01',
      'M8 11h.01',
      'M8 7h.01',
      'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z',
    ],
  },
  // Lucide: hospital
  hospital: {
    label: 'Hospital',
    svg: [
      'M12 7v4',
      'M14 21v-3a2 2 0 0 0-4 0v3',
      'M14 9h-4',
      'M18 11h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2',
      'M18 21V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16',
    ],
  },
  // Lucide: pill
  pharmacy: {
    label: 'Pharmacy',
    svg: [
      'm10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z',
      'm8.5 8.5 7 7',
    ],
  },
  // Lucide: store
  shop: {
    label: 'Shop',
    svg: [
      'M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5',
      'M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244',
      'M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05',
    ],
  },
  // Lucide: shopping-bag
  mall: {
    label: 'Mall',
    svg: [
      'M16 10a4 4 0 0 1-8 0',
      'M3.103 6.034h17.794',
      'M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z',
    ],
  },
  // Lucide: utensils
  restaurant: {
    label: 'Restaurant',
    svg: [
      'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2',
      'M7 2v20',
      'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
    ],
  },
  // Lucide: coffee
  cafe: {
    label: 'Café',
    svg: [
      'M10 2v2',
      'M14 2v2',
      'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1',
      'M6 2v2',
    ],
  },
  // Lucide: school
  school: {
    label: 'School',
    svg: [
      'M14 21v-3a2 2 0 0 0-4 0v3',
      'M18 5v16',
      'm4 6 7.106-3.79a2 2 0 0 1 1.788 0L20 6',
      'm6 11-3.52 2.147a1 1 0 0 0-.48.854V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a1 1 0 0 0-.48-.853L18 11',
      'M6 5v16',
      'M10 9a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z',
    ],
  },
  // Lucide: graduation-cap
  university: {
    label: 'University',
    svg: [
      'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z',
      'M22 10v6',
      'M6 12.5V16a6 3 0 0 0 12 0v-3.5',
    ],
  },
  // Lucide: landmark
  museum: {
    label: 'Museum',
    svg: [
      'M10 18v-7',
      'M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z',
      'M14 18v-7',
      'M18 18v-7',
      'M3 22h18',
      'M6 18v-7',
    ],
  },
  // Lucide: moon-star
  mosque: {
    label: 'Mosque',
    svg: [
      'M18 5h4',
      'M20 3v4',
      'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401',
    ],
  },
  // Lucide: church
  church: {
    label: 'Church',
    svg: [
      'M10 9h4',
      'M12 7v5',
      'M14 21v-3a2 2 0 0 0-4 0v3',
      'm18 9 3.52 2.147a1 1 0 0 1 .48.854V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6.999a1 1 0 0 1 .48-.854L6 9',
      'M6 21V7a1 1 0 0 1 .376-.782l5-3.999a1 1 0 0 1 1.249.001l5 4A1 1 0 0 1 18 7v14',
    ],
  },
  // Lucide: trees
  park: {
    label: 'Park',
    svg: [
      'M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z',
      'M7 16v6',
      'M13 19v3',
      'M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5',
    ],
  },
  // Lucide: umbrella
  beach: {
    label: 'Beach',
    svg: [
      'M12 13v7a2 2 0 0 0 4 0',
      'M12 2v2',
      'M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z',
    ],
  },
  // Lucide: plane
  airport: {
    label: 'Airport',
    svg: [
      'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z',
    ],
  },
  // Lucide: train-front
  train: {
    label: 'Train',
    svg: [
      'M8 3.1V7a4 4 0 0 0 8 0V3.1',
      'm9 15-1-1',
      'm15 15 1-1',
      'M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z',
      'm8 19-2 3',
      'm16 19 2 3',
    ],
  },
  // Lucide: bus
  bus: {
    label: 'Bus',
    svg: [
      'M8 6v6',
      'M15 6v6',
      'M2 12h19.6',
      'M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3',
      'M5 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z',
      'M9 18h5',
      'M14 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z',
    ],
  },
  // Lucide: tram-front
  metro: {
    label: 'Metro',
    svg: [
      'M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
      'M4 11h16',
      'M12 3v8',
      'm8 19-2 3',
      'm18 22-2-3',
      'M8 15h.01',
      'M16 15h.01',
    ],
  },
  // Lucide: square-parking
  parking: {
    label: 'Parking',
    svg: [
      'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
      'M9 17V7h4a3 3 0 0 1 0 6H9',
    ],
  },
  // Lucide: fuel
  fuel: {
    label: 'Fuel',
    svg: [
      'M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5',
      'M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16',
      'M2 21h13',
      'M3 9h11',
    ],
  },
  // Lucide: banknote
  bank: {
    label: 'Bank',
    svg: [
      'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z',
      'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z',
      'M6 12h.01M18 12h.01',
    ],
  },
  // Lucide: building-2
  office: {
    label: 'Office',
    svg: [
      'M10 12h4',
      'M10 8h4',
      'M14 21v-3a2 2 0 0 0-4 0v3',
      'M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2',
      'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16',
    ],
  },
  // Lucide: house
  home: {
    label: 'Home',
    svg: [
      'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8',
      'M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    ],
  },
  // Lucide: trophy
  stadium: {
    label: 'Stadium',
    svg: [
      'M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978',
      'M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978',
      'M18 9h1.5a1 1 0 0 0 0-5H18',
      'M4 22h16',
      'M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z',
      'M6 9H4.5a1 1 0 0 1 0-5H6',
    ],
  },
  // Lucide: dumbbell
  gym: {
    label: 'Gym',
    svg: [
      'M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z',
      'm2.5 21.5 1.4-1.4',
      'm20.1 3.9 1.4-1.4',
      'M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z',
      'm9.6 14.4 4.8-4.8',
    ],
  },
  // Lucide: binoculars
  viewpoint: {
    label: 'Viewpoint',
    svg: [
      'M10 10h4',
      'M19 7V4a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3',
      'M20 21a2 2 0 0 0 2-2v-3.851c0-1.39-2-2.962-2-4.829V8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v11a2 2 0 0 0 2 2z',
      'M 22 16 L 2 16',
      'M4 21a2 2 0 0 1-2-2v-3.851c0-1.39 2-2.962 2-4.829V8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2z',
      'M9 7V4a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v3',
    ],
  },
  // Lucide: star
  star: {
    label: 'Star',
    svg: [
      'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z',
    ],
  },
  // Lucide: heart
  heart: {
    label: 'Heart',
    svg: [
      'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5',
    ],
  },
  // Lucide: flag
  flag: {
    label: 'Flag',
    svg: [
      'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
    ],
  },
  // Lucide: info
  info: {
    label: 'Info',
    svg: [
      'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0Z',
      'M12 16v-4',
      'M12 8h.01',
    ],
  },
}

const ICON_NAME_SET: ReadonlySet<string> = new Set(ICON_NAMES)

export function isIconName(v: unknown): v is IconName {
  return typeof v === 'string' && ICON_NAME_SET.has(v)
}

export function searchIcons(query: string): IconName[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...ICON_NAMES]
  return ICON_NAMES.filter(
    (name) => name.toLowerCase().includes(q) || ICONS[name].label.toLowerCase().includes(q),
  )
}
