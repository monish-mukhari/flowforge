import { Icon } from "./Icon";
export const CheckFeature = ({ label }: { label: string }) => {
  return (
    <div className="flex">
      <div className="flex flex-col justify-center">
        <div className="pr-2">
          <CheckMark />
        </div>
      </div>
      {label}
    </div>
  );
};

function CheckMark() {
  return <Icon name="published" size={18} className="text-success" />;
}
