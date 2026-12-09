import { configure } from "@testing-library/react";

const fullAppRenderBudgetMs = 5_000;

configure({ asyncUtilTimeout: fullAppRenderBudgetMs });
