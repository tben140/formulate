import { FIXTURE_FILTERS } from "@formulate/shopify/fixtures";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";

import { FilteredListing } from "./collection-filters";

/**
 * Search & Discovery filters beside a listing: a sidebar on a wide screen, a
 * full-screen sheet behind the Filter button on a phone. GET forms, so every
 * filtered page is a plain URL.
 */
const meta = {
  title: "Catalogue/Filtered listing",
  component: FilteredListing,
  args: {
    filters: FIXTURE_FILTERS,
    params: new URLSearchParams(),
    path: "/collections/performance",
    productCount: 6,
    total: 6,
    children: <p>The products go here.</p>,
  },
  decorators: [
    (Story) => (
      <div className="w-[64rem]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FilteredListing>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unfiltered: Story = {};

/** Filters applied: a chip each, to remove them one at a time. */
export const Applied: Story = {
  args: {
    params: new URLSearchParams(
      "filter.v.option.flavour=Vanilla&filter.v.price.gte=10&filter.v.price.lte=25",
    ),
    productCount: 1,
    total: 1,
  },
  play: async ({ canvas }) => {
    const chips = canvas.getByRole("list", { name: "Active filters" });
    await expect(chips).toHaveTextContent("Vanilla");
  },
};

/** Sortable, as on a collection (search sorts by relevance). */
export const Sortable: Story = { args: { sortable: true } };
