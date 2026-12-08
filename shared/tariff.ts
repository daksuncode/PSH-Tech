// PLN non-subsidised tariffs, Rp/kWh, as reported for Q4 2026 (unchanged from Q3).

/** Household R-1 1.300–2.200 VA. */
export const PLN_TARIFF_R1 = 1444.7;
/** Business B-2 6.600 VA–200 kVA. */
export const PLN_TARIFF_B2 = 1444.7;
/** Industrial I-3 above 200 kVA (medium voltage), off-peak (LWBP) rate. */
export const PLN_TARIFF_I3 = 1114.74;

/**
 * Household tiers by connected power. `layak`: "tidak" = the subsidised rate is too
 * cheap for PV to pay back; "pertimbangkan" = possible but marginal; "ya" = full calculation.
 */
export const GOLONGAN_RUMAH = [
  { id: "450", label: "450 VA (subsidi)", tarif: 415, layak: "tidak" },
  { id: "900", label: "900 VA (subsidi)", tarif: 605, layak: "pertimbangkan" },
  { id: "900-rtm", label: "900 VA RTM (nonsubsidi)", tarif: 1352, layak: "pertimbangkan" },
  { id: "1300", label: "1.300 VA", tarif: PLN_TARIFF_R1, layak: "ya" },
  { id: "2200", label: "2.200 VA", tarif: PLN_TARIFF_R1, layak: "ya" },
  { id: "3500", label: "3.500–5.500 VA (R-2)", tarif: 1699.53, layak: "ya" },
  { id: "6600", label: "6.600 VA ke atas (R-3)", tarif: 1699.53, layak: "ya" },
] as const;
