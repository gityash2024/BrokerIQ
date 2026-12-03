const web = (file: string, label: string) => ({
  src: `/product/ui123-web-${file}.webp`,
  label,
  caption: 'Current Web interface · Private details concealed',
});

const android = (file: string, label: string) => ({
  src: `/product/ui123-native-${file}.webp`,
  label,
  caption: 'Current Android interface · Blank workflow form',
});

// Actual current UI captures; provenance: docs/ui-redesign-20261203/GALLERY-PROVENANCE.json.
// Download and release information continues to come from the verified release manifest.
export const productGalleries = [
  { title: 'Customer portal', screenshots: [web('customer', 'Rental search and filters')] },
  {
    title: 'Broker workspace',
    screenshots: [
      web('broker-inventory', 'Add property and organise inventory'),
      web('broker-capture', 'Capture and review source documents'),
      web('broker-requirement', 'Record a client requirement'),
    ],
  },
  {
    title: 'Android app',
    mobile: true,
    screenshots: [
      android('000-add-property', 'Native property form'),
      android('001-capture', 'Mobile document capture'),
      android('002-features', 'Workspace navigation and tools'),
      android('003-privacy', 'Privacy and permission choices'),
    ],
  },
  {
    title: 'Super Admin',
    screenshots: [
      web('admin-modules', 'Modules and role permissions'),
      web('admin-system', 'System workspace'),
    ],
  },
];
