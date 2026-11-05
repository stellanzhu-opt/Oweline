import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      // The packaging output is generated and is not part of the source
      // tree. Linting it would report the bundled output as project code.
      "dist/**",
      "next-env.d.ts",
      "scripts/**",
    ],
  },
];

export default eslintConfig;
