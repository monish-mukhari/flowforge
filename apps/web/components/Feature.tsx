import { Icon } from "./Icon";
export const Feature = ({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) => {
  return (
    <div className="flex pl-8">
      <Check />
      <div className="flex flex-col justify-center pl-2">
        <div className="flex">
          <div className="font-medium text-sm">{title}</div>
          <div className="text-sm pl-1">{subtitle}</div>
        </div>
      </div>
    </div>
  );
};

function Check() {
  return <Icon name="check" size={18} className="text-success" />;
}
