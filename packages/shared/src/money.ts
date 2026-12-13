/** All money is integer paise. Format only at the UI edge. Whole-rupee amounts omit ".00". */
export const formatINR = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: paise % 100 === 0 ? 0 : 2 }).format(paise / 100)
