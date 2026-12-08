import { FC, SVGProps } from "react";
import { FileBarChart, CircleUserRound, Gem, Wallet } from "lucide-react";
import TextHighlight from "../TextHighlight";

type DetailsRowProps = {
  className?: string;
  text: string;
  highlightColor?: "green" | "yellow" | "red";
  icon: "status" | "students" | "level" | "price";
};

const iconMap: Record<DetailsRowProps["icon"], FC<SVGProps<SVGSVGElement>>> = {
  status: FileBarChart,
  students: CircleUserRound,
  level: Gem,
  price: Wallet,
};

const DetailsRow = ({
  className = "",
  text,
  highlightColor,
  icon,
}: DetailsRowProps) => {
  const Icon = iconMap[icon];
  return (
    <div
      className={`justify-start items-center gap-2 inline-flex ${className}`}
    >
      <Icon color="var(--purple-600)" />
      {highlightColor ? (
        <TextHighlight color={highlightColor} text={text} />
      ) : (
        <div className="label">{text}</div>
      )}
    </div>
  );
};

export default DetailsRow;
