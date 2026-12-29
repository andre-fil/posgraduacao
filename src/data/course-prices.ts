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
  egress: "50%",
};

export const psicopedagogiaPrices: CoursePrices = {
  firstTwoMonths: "R$ 50,00",
  original: "R$ 189,90/mês",
  punctuality: "R$ 119,90/mês",
  egress: "50%",
};
