export default {
  testEnvironment: 'jest-environment-jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  transformIgnorePatterns: ['/node_modules/d3select/'],
  modulePathIgnorePatterns: ['<rootDir>/vite/'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/cdk/'],
  transform: {
    '^.+\\.(m?js|jsx|ts|tsx)$': 'babel-jest',
    '\\.(jpg|jpeg|png|gif|webp|svg)$': 'jest-transform-stub',
  },
  moduleNameMapper: {
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
};
