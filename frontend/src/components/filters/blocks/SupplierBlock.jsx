import { FilterSearchField } from "../FilterSearchField";

export const SupplierBlock = ({ options }) => {
  return (
    <FilterSearchField
      ariaLabel="Поставщик оборудования"
      allowEmpty
      field="supplier_id"
      options={options?.suppliers}
      placeholder="Все поставщики"
    />
  );
};
