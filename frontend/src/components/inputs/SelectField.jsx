import { SearchableSelect } from "./SearchableSelect";

export const SelectField = ({
  label,
  value,
  options,
  isEditing,
  onChange,
  placeholder = "—",
  className = "",
  disabled = false,
  error,
}) => {
  if (!isEditing) return null;

  return (
    <SearchableSelect
      label={label}
      value={value == null ? null : Number(value)}
      options={options?.map((option) => ({ ...option, id: Number(option.id) }))}
      onChange={(id) => onChange(id)}
      placeholder={placeholder}
      className={className}
      isDisabled={disabled}
      error={error}
      searchable={false}
    />
  );
};
