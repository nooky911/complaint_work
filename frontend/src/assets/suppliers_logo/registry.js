import chkzLogo from "./chkz.png";
import gorizontLogo from "./gorizont.svg";
import inpromserviceLogo from "./inpromservice.svg";
import ptfkZteoLogo from "./ptfk_zteo.webp";
import zdTransLogo from "./zd_trans.png";

const supplierLogos = new Map([
  ["ОООЧКЗ", chkzLogo],
  ["ЧКЗ", chkzLogo],
]);

const inpromserviceWordmark = { src: inpromserviceLogo, wide: true };

const zdTransWordmark = { src: zdTransLogo, wide: true };

const supplierWordmarks = new Map([
  ["ОООЖДТРАНС", zdTransWordmark],
  ["ЖДТРАНС", zdTransWordmark],
  ["ОООГОРИЗОНТ", { src: gorizontLogo }],
  ["ГОРИЗОНТ", { src: gorizontLogo }],
  ["АОПТФКЗТЭО", { src: ptfkZteoLogo }],
  ["ПТФКЗТЭО", { src: ptfkZteoLogo }],
  ["ОООИНПРОМСЕРВИС", inpromserviceWordmark],
  ["ИНПРОМСЕРВИС", inpromserviceWordmark],
]);

export function getSupplierBrand(name) {
  const key = name?.toLocaleUpperCase("ru").replace(/[^\p{L}\p{N}]/gu, "");
  return { icon: supplierLogos.get(key), wordmark: supplierWordmarks.get(key) };
}
