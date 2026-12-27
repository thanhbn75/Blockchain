import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

const RecordRegistryModule = buildModule("RecordRegistryModule", (m) => {
  const recordRegistry = m.contract("RecordRegistry");

  return { recordRegistry };
});

export default RecordRegistryModule;
