import { Box } from "@mui/material";

interface BrandLogoProps {
    size: number;
    lightVariant?: "default" | "light";
    alt?: string;
}

const logoDirectory = "/images/brand";

export const BrandLogo = ({
    size,
    alt = "",
    lightVariant = "default",
}: BrandLogoProps) => (
    <Box
        component="span"
        sx={(theme) => ({
            display: "inline-flex",
            verticalAlign: "middle",
            flexShrink: 0,
            "& .onme-logo-dark": { display: "none" },
            ...theme.applyStyles("dark", {
                "& .onme-logo-default": { display: "none" },
                "& .onme-logo-dark": { display: "block" },
            }),
        })}
    >
        <img
            className="onme-logo-default"
            src={`${logoDirectory}/icon-${lightVariant}.svg`}
            width={size}
            height={size}
            alt={alt}
            draggable={false}
        />
        <img
            className="onme-logo-dark"
            src={`${logoDirectory}/icon-dark.svg`}
            width={size}
            height={size}
            alt={alt}
            draggable={false}
        />
    </Box>
);
