/**
 * The reference data production is built from: 3 regions, 23 branches and the
 * two departments every branch opens on day one.
 *
 * ── Where the coordinates came from ───────────────────────────────────────
 *
 * Not geocoded from branch names. Geocoding "Reading" returns the town centre,
 * which is not where the church meets, and for Birmingham and London it would
 * return the same point twice because each of those cities holds two branches.
 *
 * Seventeen are the church's own data, read from the `agile-store-locator`
 * plugin on kharis.org, which serves venue-level coordinates. Five come from
 * the addresses published on the KP2 page, resolved through postcodes.io.
 * Swindon, both London branches and KP2 Birmingham were supplied directly on
 * 31/12/2026 and each was confirmed by reverse geocoding: SE25 6DJ resolves to
 * South Norwood Hill, SN2 1PE to Bessemer Road East, B23 6TX to Wesley Road.
 *
 * Every one of the seventeen was cross-checked against its own postcode.
 * Fifteen agreed to within 300 m. Brighton was out by 1.8 km, and reverse
 * geocoding put its coordinates 2 m from BN2 9AA, which is also what the
 * site's own street line says, so the site's separate postcode field (BN2 4GS)
 * is the wrong one and BN2 9AA is used here.
 *
 * **Coordinates are not optional.** Since #158 removed the hardcoded map
 * array, `/fellowships/map` plots branches from these columns alone, so a null
 * pair makes a branch invisible and stops it ever being anyone's nearest.
 *
 * ── Two things that are deliberate and look like mistakes ─────────────────
 *
 * London and KP2 London share a building, so they share a coordinate pair.
 * Two pins stack on the map and "nearest branch" between them is a tie. That
 * was the decision taken when both moved to 189 South Norwood Hill.
 *
 * London now sits 3.2 km from Croydon, where it was 11 km away in Kensington.
 * Both are in the London Borough of Croydon, so a member in Thornton Heath may
 * resolve to either. Correct, and worth knowing before members sign up.
 */

export interface ReferenceRegion {
  regionName: string;
  country: string;
}

/**
 * Named by country, per the production plan's "regions by country" ruling.
 * This differs from `seed.ts`, which uses 'Greater Accra' and 'Western Area'.
 * The seed is a developer's demo fixture and never runs against production.
 */
export const REFERENCE_REGIONS: ReferenceRegion[] = [
  { regionName: 'United Kingdom', country: 'United Kingdom' },
  { regionName: 'Ghana', country: 'Ghana' },
  { regionName: 'Sierra Leone', country: 'Sierra Leone' },
];

export interface ReferenceBranch {
  branchName: string;
  branchType: 'Main' | 'Phase2';
  region: string;
  city: string;
  address: string;
  postalCode: string | null;
  latitude: number;
  longitude: number;
}

export const REFERENCE_BRANCHES: ReferenceBranch[] = [
  { branchName: 'London', branchType: 'Main', region: 'United Kingdom', city: 'London', address: '189 South Norwood Hill', postalCode: 'SE25 6DJ', latitude: 51.406433, longitude: -0.086203 },
  { branchName: 'Birmingham', branchType: 'Main', region: 'United Kingdom', city: 'Birmingham', address: 'Chester Street, Aston', postalCode: 'B6 4BE', latitude: 52.492590, longitude: -1.887221 },
  { branchName: 'Brighton', branchType: 'Main', region: 'United Kingdom', city: 'Brighton', address: 'Richmond Parade', postalCode: 'BN2 9AA', latitude: 50.826519, longitude: -0.133257 },
  { branchName: 'Bristol', branchType: 'Main', region: 'United Kingdom', city: 'Bristol', address: "St Bede's Catholic College, Long Cross, Lawrence Weston", postalCode: 'BS11 0SU', latitude: 51.505077, longitude: -2.656574 },
  { branchName: 'Chatham', branchType: 'Main', region: 'United Kingdom', city: 'Chatham', address: 'Strood Academy, Carnation Road', postalCode: 'ME2 2SX', latitude: 51.397854, longitude: 0.466407 },
  { branchName: 'Chelmsford', branchType: 'Main', region: 'United Kingdom', city: 'Chelmsford', address: 'Victoria Road', postalCode: 'CM1 1NZ', latitude: 51.737242, longitude: 0.471976 },
  { branchName: 'Coventry', branchType: 'Main', region: 'United Kingdom', city: 'Coventry', address: 'The Caribbean Centre, 159 Spon Street', postalCode: 'CV1 3BB', latitude: 52.408348, longitude: -1.518994 },
  { branchName: 'Croydon', branchType: 'Main', region: 'United Kingdom', city: 'Croydon', address: 'London Road, Broad Green', postalCode: 'CR0 2TB', latitude: 51.379660, longitude: -0.103788 },
  { branchName: 'Luton', branchType: 'Main', region: 'United Kingdom', city: 'Luton', address: 'High Town Road', postalCode: 'LU2 0BW', latitude: 51.884288, longitude: -0.412551 },
  { branchName: 'Northampton', branchType: 'Main', region: 'United Kingdom', city: 'Northampton', address: 'The Salvation Army, 8 Tower Street', postalCode: 'NN1 2SN', latitude: 52.239975, longitude: -0.901261 },
  { branchName: 'Nottingham', branchType: 'Main', region: 'United Kingdom', city: 'Nottingham', address: 'Bluecoat Wollaton Academy, Sutton Passeys Crescent', postalCode: 'NG8 1EA', latitude: 52.951474, longitude: -1.198779 },
  { branchName: 'Orpington', branchType: 'Main', region: 'United Kingdom', city: 'Orpington', address: 'The Salvation Army, Wellington Road, St Mary Cray', postalCode: 'BR5 4AQ', latitude: 51.384528, longitude: 0.110626 },
  { branchName: 'Reading', branchType: 'Main', region: 'United Kingdom', city: 'Reading', address: 'The Wren School, 61-63 Bath Road, Southcote', postalCode: 'RG30 2BB', latitude: 51.446353, longitude: -0.999260 },
  { branchName: 'Swindon', branchType: 'Main', region: 'United Kingdom', city: 'Swindon', address: "St Mary's Catholic Primary School, Bessemer Road East", postalCode: 'SN2 1PE', latitude: 51.573968, longitude: -1.794911 },
  { branchName: 'Manchester', branchType: 'Main', region: 'United Kingdom', city: 'Manchester', address: 'Northfleet Road, Peel Green, Eccles', postalCode: 'M30 7PQ', latitude: 53.478643, longitude: -2.379326 },
  { branchName: 'Accra', branchType: 'Main', region: 'Ghana', city: 'Accra', address: 'Narpo Hotels, Nsawam Road, Near Mile 7 Police Station', postalCode: null, latitude: 5.630903, longitude: -0.238623 },
  { branchName: 'Freetown', branchType: 'Main', region: 'Sierra Leone', city: 'Freetown', address: 'Robert Hall, 23 Robert Street', postalCode: null, latitude: 8.481015, longitude: -13.238741 },
  { branchName: 'KP2 Barking', branchType: 'Phase2', region: 'United Kingdom', city: 'Barking', address: 'Greatfields School, Net Street', postalCode: 'IG11 7QG', latitude: 51.533350, longitude: 0.084052 },
  { branchName: 'KP2 Birmingham', branchType: 'Phase2', region: 'United Kingdom', city: 'Birmingham', address: 'Erdington Methodist Church, Wesley Road, Erdington', postalCode: 'B23 6TX', latitude: 52.526968, longitude: -1.840347 },
  { branchName: 'KP2 London', branchType: 'Phase2', region: 'United Kingdom', city: 'London', address: '189 South Norwood Hill', postalCode: 'SE25 6DJ', latitude: 51.406433, longitude: -0.086203 },
  { branchName: 'KP2 Peterborough', branchType: 'Phase2', region: 'United Kingdom', city: 'Peterborough', address: 'Thomas Deacon Academy, Queens Gardens', postalCode: 'PE1 2UW', latitude: 52.587597, longitude: -0.233983 },
  { branchName: 'KP2 Romford', branchType: 'Phase2', region: 'United Kingdom', city: 'Romford', address: 'Marshalls Park Academy, Pettits Lane', postalCode: 'RM1 4EH', latitude: 51.590154, longitude: 0.184187 },
  { branchName: 'KP2 Southampton', branchType: 'Phase2', region: 'United Kingdom', city: 'Southampton', address: "St Patrick's Parish Centre, Porchester Road, Woolston", postalCode: 'SO19 2JB', latitude: 50.898305, longitude: -1.371184 },
];

/**
 * The two departments every branch opens on day one, and why only these two.
 *
 * The catalogue that 0077 seeds is only names. A branch has nothing until an
 * instance exists in `branch_departments`, and these two are the ones whose
 * absence silently removes function rather than merely offering less:
 *
 *   - `Admin`     the lead and deputy of a branch's Admin department resolve
 *                 as Branch Data Admin with no role grant at all
 *                 (auth/service.ts), and its active members are who may take a
 *                 register (attendance/service.ts) and capture a first-timer
 *                 (forms/service.ts). Without it nobody in the branch can.
 *   - `Follow-Up Team`  followups/assignments-service.ts joins on this exact
 *                 string to decide who may assign on the branch queue. Without
 *                 it only the Main Pastor can.
 *
 * Every other department is the branch's own to open when it has someone to
 * run it. Lead and deputy stay null here, which leaves each row inert until a
 * branch fills them.
 */
export const DAY_ONE_DEPARTMENTS = ['Admin', 'Follow-Up Team'] as const;
