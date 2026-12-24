import { FilterSection } from "./blocks/FilterSection";
import { LocomotiveBlock } from "./blocks/LocomotiveBlock";
import { EquipmentBlock } from "./blocks/EquipmentBlock";
import { RepairBlock } from "./blocks/RepairBlock";
import { WarrantyBlock } from "./blocks/WarrantyBlock";
import { TtnBlock } from "./blocks/TtnBlock";
import { SupplierBlock } from "./blocks/SupplierBlock";
import { StatusBlock } from "./blocks/StatusBlock";
import { TasksBlock } from "./blocks/TasksBlock";
import { useAuth } from "../../context/AuthContext";
import { canFilterLocoTeamCases } from "../../utils/userSections";
import { canControlCase } from "../../hooks/api/useCaseControl";
import { BLOCK_TITLES } from "../../constants/labels";
import { filterSectionsConfig } from "./FilterSectionConfig";

export const FilterSectionsRenderer = ({
  direction = "loco",
  restricted = false,
  openSections,
  toggleSection,
  getSectionCount,
  sectionThemes,
  filters,
  options,
  updateFilter,
  userOptions,
  taskStatusCodes,
  taskStatusError,
}) => {
  const { user } = useAuth();
  const componentMap = {
    LocomotiveBlock,
    EquipmentBlock,
    RepairBlock,
    WarrantyBlock,
    TtnBlock,
    SupplierBlock,
    StatusBlock,
    TasksBlock,
  };

  return filterSectionsConfig
    .filter(
      (section) =>
        (section.key !== "tasks" || canControlCase(user, direction)) &&
        (!restricted || !["ttn", "suppliers", "status"].includes(section.key)),
    )
    .map((sectionConfig) => {
      const {
        key,
        title,
        icon,
        component: componentName,
        keys,
      } = sectionConfig;
      const Component = componentMap[componentName];

      const componentProps = {
        direction,
        filters,
        options,
        updateFilter,
      };

      if (componentName === "StatusBlock") {
        componentProps.userOptions = userOptions;
        componentProps.showTeamFilter =
          direction === "loco" && !restricted && canFilterLocoTeamCases(user);
        if (user?.id != null) {
          componentProps.profileOwner = {
            id: user.id,
            name: user.full_name || user.login,
          };
        }
      } else if (componentName === "TasksBlock") {
        componentProps.restricted = restricted;
        componentProps.userId = user?.id;
        componentProps.taskStatusCodes = taskStatusCodes;
        componentProps.taskStatusError = taskStatusError;
      }

      return (
        <FilterSection
          key={key}
          title={
            direction === "train" && key === "locomotive"
              ? BLOCK_TITLES.train_block
              : title
          }
          icon={icon}
          isOpen={openSections[key]}
          onToggle={() => toggleSection(key)}
          activeCount={getSectionCount(keys)}
          colorTheme={sectionThemes[key]}
        >
          <Component {...componentProps} />
        </FilterSection>
      );
    });
};
