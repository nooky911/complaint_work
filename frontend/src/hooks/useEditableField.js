export const useEditableField = (value, onChange, type = "text") => {
  const handleChange = (e) => {
    const val = e.target.value;
    if (type === "integer" && !/^\d*$/.test(val)) return;
    if (type === "number" || type === "integer") {
      onChange(val === "" ? null : Number(val));
    } else {
      onChange(val);
    }
  };

  const displayValue = value === null || value === undefined ? "" : value;

  return {
    handleChange,
    displayValue,
  };
};
