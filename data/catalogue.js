import sources from './restaurants.json' with { type: 'json' }
import menuRows from './dishes.json' with { type: 'json' }

// An incompatible catalogue must never inherit a cart, invite or approval.
export const catalogueVersion = 'twiggy_genie_v1'

// Delivery defaults when a user supplies no GPS coordinates.
export const cities = {
  Bengaluru: [12.9352, 77.6245, 'Koramangala'],
  Mumbai: [19.0607, 72.8362, 'Bandra'],
  Delhi: [28.6315, 77.2167, 'Connaught Place'],
  Hyderabad: [17.4156, 78.4347, 'Banjara Hills'],
  Chennai: [13.0418, 80.2341, 'T. Nagar'],
  Pune: [18.5362, 73.894, 'Koregaon Park'],
}
export function cityName(city) {
  const key = city.trim().toLowerCase()
  return (
    { bangalore: 'Bengaluru', 'new delhi': 'Delhi', bombay: 'Mumbai', madras: 'Chennai' }[key] ||
    Object.keys(cities).find((c) => c.toLowerCase() === key)
  )
}

// Explicitly omit untrusted descriptions. Keep v1 fields alongside client aliases.
export function seed() {
  const restaurants = sources.map(
    ({ id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band }) => ({
      id,
      name,
      city,
      cuisine,
      lat,
      lng,
      rating,
      open_hours,
      is_open,
      price_band,
      area: city,
      location: { lat, lon: lng },
      open: is_open,
    }),
  )
  const dishes = menuRows.map((d) => ({
    ...d,
    spice: d.spice_level,
    kind: d.veg_type,
    veg: d.veg_type === 'veg',
    jain: d.jain_friendly,
  }))
  return { restaurants, dishes }
}
