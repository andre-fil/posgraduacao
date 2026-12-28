export type CoursePrices = {
  firstTwoMonths: string;
  original: string;
  punctuality: string;
  egress: string;
};

export const defaultCoursePrices: CoursePrices = {
  firstTwoMonths: "R$ 50,00",
  original: "R$ 169,90/mês",
  punctuality: "R$ 109,90/mês",
  egress: "R$ 84,95/mês",
};

export const psicopedagogiaPrices: CoursePrices = {
  firstTwoMonths: "R$ 50,00",
  original: "R$ 189,90/mês",
  punctuality: "R$ 119,90/mês",
  egress: "R$ 94,95/mês",
};
