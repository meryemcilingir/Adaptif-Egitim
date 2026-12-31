/**
 * English text of the demo catalog (`SEED_LANG=en`).
 *
 * Only the human-readable text lives here; codes, colors, cognitive levels and
 * prerequisite links come from `course-catalog.ts`, so both languages build the
 * same records. Entries are keyed by program/course code, and every course lists
 * its outcomes in the same order as the Turkish catalog (`seed-lang.spec.ts`
 * checks that nothing is missing).
 */

export const PROGRAM_NAMES_EN: Readonly<Record<string, string>> = {
  TBM: 'Basic Sciences Program',
  BLM: 'Computer Engineering',
  EEM: 'Electrical and Electronics Engineering',
  MAK: 'Mechanical Engineering',
  END: 'Industrial Engineering',
  INS: 'Civil Engineering',
  MBG: 'Molecular Biology and Genetics',
  IVB: 'Statistics and Data Science',
  YZM: 'Software Engineering',
  YZD: 'Artificial Intelligence and Data Engineering',
};

export interface CourseTextEn {
  readonly name: string;
  readonly description: string;
  /** `[title, description]` per outcome, in catalog order. */
  readonly outcomes: readonly (readonly [string, string])[];
}

export const COURSE_TEXT_EN: Readonly<Record<string, CourseTextEn>> = {
  MAT101: {
    name: 'Calculus I',
    description:
      'Theoretical foundations of limits, continuity, derivatives and integrals, with engineering applications.',
    outcomes: [
      ['Defines the concept of a limit', 'States the epsilon-delta definition of the limit of a function.'],
      ['Explains the conditions for continuity', 'Explains the three conditions for continuity at a point with an example.'],
      ['Applies differentiation rules', 'Applies the product, quotient and chain rules to composite functions.'],
      ['Solves maximum-minimum problems', 'Finds extreme values with the first and second derivative tests.'],
      ['Computes definite integrals', 'Computes areas using Riemann sums and the fundamental theorem.'],
      ['Chooses integration techniques', 'Chooses between substitution and integration by parts and justifies the choice.'],
      ['Models applied problems', 'Turns a physical situation into a derivative or integral model.'],
    ],
  },
  FIZ102: {
    name: 'Physics II: Mechanics',
    description: 'Newtonian mechanics, conservation laws and rigid-body dynamics.',
    outcomes: [
      ['Recognizes vector quantities', 'Distinguishes scalar and vector quantities.'],
      ["Explains Newton's laws", 'Explains the three laws of motion with everyday examples.'],
      ['Draws free-body diagrams', 'Shows the forces in complex systems correctly.'],
      ['Applies conservation of energy', 'Sets up the energy balance in systems with and without friction.'],
      ['Solves momentum problems', 'Analyzes elastic and inelastic collisions.'],
      ['Analyzes rotational dynamics', 'Uses moment of inertia and conservation of angular momentum.'],
    ],
  },
  BIL203: {
    name: 'Data Structures and Algorithms',
    description: 'Core data structures, algorithm design and complexity analysis.',
    outcomes: [
      ['Defines complexity notation', 'States Big-O, Big-Theta and Big-Omega notation.'],
      ['Compares arrays and linked lists', 'Justifies the cost of access, insertion and deletion.'],
      ['Implements stacks and queues', 'Uses LIFO and FIFO structures to solve problems.'],
      ['Implements tree structures', 'Performs insertion, deletion and traversal in a binary search tree.'],
      ['Analyzes sorting algorithms', 'Compares merge sort, quicksort and heapsort by cost.'],
      ['Applies graph algorithms', 'Applies BFS, DFS and shortest-path algorithms.'],
      ['Justifies algorithm choice', 'Chooses and defends the best algorithm under the given constraints.'],
    ],
  },
  IST201: {
    name: 'Probability and Statistics',
    description: 'Probability theory, distributions, sampling and hypothesis testing.',
    outcomes: [
      ['Defines the probability axioms', 'States the Kolmogorov axioms.'],
      ['Explains conditional probability', "Explains Bayes' theorem with an example."],
      ['Applies discrete distributions', 'Uses the binomial and Poisson distributions to solve problems.'],
      ['Applies continuous distributions', 'Computes probabilities and z-scores with the normal distribution.'],
      ['Builds confidence intervals', 'Computes a confidence interval for a given sample size.'],
      ['Interprets hypothesis tests', 'Interprets the p-value correctly in context.'],
    ],
  },
  KIM110: {
    name: 'General Chemistry',
    description: 'Atomic structure, periodic properties, bonding and stoichiometry.',
    outcomes: [
      ['Describes atomic structure', 'States the subatomic particles and electron configuration.'],
      ['Explains periodic trends', 'Explains trends in ionization energy and electronegativity.'],
      ['Classifies chemical bonds', 'Distinguishes ionic, covalent and metallic bonds.'],
      ['Performs stoichiometry calculations', 'Solves limiting-reagent problems with the mole concept.'],
      ['Analyzes reaction yield', 'Interprets the difference between theoretical and actual yield.'],
    ],
  },
  BIL301: {
    name: 'Database Systems',
    description: 'The relational model, normalization, SQL and transaction management.',
    outcomes: [
      ['Defines the relational model', 'States the concepts of table, key and relationship.'],
      ['Reads entity-relationship diagrams', 'Converts an ER diagram into a relational schema.'],
      ['Writes SQL queries', 'Writes queries with joins, grouping and subqueries.'],
      ['Applies normalization', 'Brings a schema to third normal form (3NF).'],
      ['Analyzes transaction isolation', 'Compares the ACID properties and isolation levels.'],
      ['Evaluates query performance', 'Defends an indexing strategy based on cost analysis.'],
    ],
  },
  EEM205: {
    name: 'Circuit Analysis',
    description: 'Analysis of direct and alternating current circuits.',
    outcomes: [
      ['Recognizes circuit elements', 'Describes the behavior of resistors, capacitors and inductors.'],
      ["Explains Kirchhoff's laws", 'Explains the current and voltage laws on a circuit.'],
      ['Applies the node-voltage method', 'Sets up the system of equations for multi-node circuits.'],
      ['Derives the Thevenin equivalent', 'Reduces a complex circuit to an equivalent source.'],
      ['Analyzes transient response', 'Interprets the time constant in RC and RL circuits.'],
      ['Evaluates AC circuit performance', 'Interprets the power factor with phasor analysis.'],
    ],
  },
  EEM310: {
    name: 'Digital Electronics',
    description: 'Logic gates, sequential circuits and digital design.',
    outcomes: [
      ['Recognizes number systems', 'Converts between binary, octal and hexadecimal.'],
      ['Explains logic gates', 'Interprets the truth tables of the basic gates.'],
      ['Simplifies Boolean expressions', 'Reduces an expression with a Karnaugh map.'],
      ['Designs sequential circuits', 'Designs a counter with flip-flops.'],
      ['Analyzes state machines', 'Compares Moore and Mealy machines.'],
    ],
  },
  MAK220: {
    name: 'Thermodynamics',
    description: 'Energy, entropy and thermodynamic cycles.',
    outcomes: [
      ['Defines thermodynamic systems', 'Distinguishes open, closed and isolated systems.'],
      ['Explains the first law', 'Explains conservation of energy for a control volume.'],
      ['Applies equations of state', 'Calculates with the ideal gas law and steam tables.'],
      ['Computes entropy change', 'Computes entropy for reversible and irreversible processes.'],
      ['Analyzes cycle efficiency', 'Compares the Carnot, Rankine and Otto cycles.'],
      ['Evaluates system design', 'Justifies a proposal to improve efficiency.'],
    ],
  },
  MAK315: {
    name: 'Fluid Mechanics',
    description: 'Fluid statics, continuity and pipe flow.',
    outcomes: [
      ['Recognizes fluid properties', 'Describes density, viscosity and pressure.'],
      ['Explains hydrostatic pressure', 'Explains how pressure changes with depth.'],
      ['Applies the continuity equation', 'Applies conservation of mass to pipe systems.'],
      ["Applies Bernoulli's equation", 'Solves for velocity and pressure with the energy equation.'],
      ['Analyzes friction losses', 'Computes losses based on the Reynolds number.'],
    ],
  },
  END240: {
    name: 'Operations Research',
    description: 'Linear programming, network models and decision analysis.',
    outcomes: [
      ['Defines decision variables', 'Breaks a problem down into the parts of a mathematical model.'],
      ['Explains the linear model', 'Interprets the objective function and the constraints.'],
      ['Applies the simplex method', 'Solves a model in standard form with the simplex method.'],
      ['Performs sensitivity analysis', 'Examines how a change in coefficients affects the solution.'],
      ['Applies network models', 'Solves shortest-path and maximum-flow problems.'],
      ['Justifies the choice of model', 'Defends the model that fits the structure of the problem.'],
    ],
  },
  END330: {
    name: 'Quality Management',
    description: 'Statistical process control and process improvement.',
    outcomes: [
      ['Defines quality concepts', 'States the dimensions of quality and the components of its cost.'],
      ['Explains sources of variation', 'Explains the difference between common and special causes.'],
      ['Builds control charts', 'Builds X-bar and R charts from data.'],
      ['Computes process capability', 'Interprets the Cp and Cpk indices.'],
      ['Develops an improvement proposal', 'Proposes an improvement based on root-cause analysis.'],
    ],
  },
  INS210: {
    name: 'Statics and Strength of Materials',
    description: 'Equilibrium, internal forces, and stress and strain.',
    outcomes: [
      ['Defines equilibrium conditions', 'States force and moment equilibrium.'],
      ['Explains support reactions', 'Determines the reaction components for each support type.'],
      ['Draws internal force diagrams', 'Draws shear force and bending moment diagrams.'],
      ['Computes stresses', 'Computes normal and shear stresses.'],
      ['Analyzes section safety', 'Checks whether a section is adequate against the allowable stress.'],
    ],
  },
  INS340: {
    name: 'Reinforced Concrete Design',
    description: 'Behavior of reinforced concrete members and design principles.',
    outcomes: [
      ['Recognizes material behavior', 'Describes the stress-strain relationship of concrete and reinforcement.'],
      ['Explains limit state design', 'Explains the ultimate and serviceability limits.'],
      ['Computes beam reinforcement', 'Determines the reinforcement area under bending.'],
      ['Designs shear reinforcement', 'Sets the stirrup spacing according to the building code.'],
      ['Evaluates design options', 'Justifies the balance between cost and safety.'],
    ],
  },
  MBG150: {
    name: 'Cell Biology',
    description: 'Cell structure, organelles and cellular processes.',
    outcomes: [
      ['Recognizes cell organelles', 'Describes the structure and function of the organelles.'],
      ['Explains membrane transport', 'Explains the difference between passive and active transport.'],
      ['Applies the cell cycle', 'Identifies the phases of mitosis in a microscope image.'],
      ['Analyzes signaling pathways', 'Interprets receptor-ligand interactions.'],
      ['Evaluates experimental results', 'Interprets cellular experiment data with justification.'],
    ],
  },
  MBG320: {
    name: 'Molecular Genetics',
    description: 'DNA replication, gene expression and genetic engineering.',
    outcomes: [
      ['Recognizes nucleic acid structure', 'States the structural differences between DNA and RNA.'],
      ['Explains replication', 'Explains the semi-conservative replication mechanism.'],
      ['Applies gene expression', 'Follows the steps of transcription and translation.'],
      ['Designs a PCR', 'Designs primers for a target sequence.'],
      ['Analyzes the effect of mutations', 'Examines the effect of point mutations on the protein.'],
    ],
  },
  IVB260: {
    name: 'Data Visualization',
    description: 'Principles of visual encoding, chart choice and narrative design.',
    outcomes: [
      ['Recognizes visual encodings', 'Describes the position, length and color channels.'],
      ['Explains chart types', 'Explains how to choose a chart for the data type.'],
      ['Produces a visualization', 'Builds a meaningful chart from a data set.'],
      ['Analyzes misleading charts', 'Spots errors such as axis manipulation.'],
      ['Evaluates narrative design', 'Justifies whether a design fits its audience.'],
    ],
  },
  IVB410: {
    name: 'Multivariate Statistics',
    description: 'Regression, dimensionality reduction and clustering methods.',
    outcomes: [
      ['Defines covariance structure', 'States the covariance and correlation matrices.'],
      ['Explains multiple regression', 'Explains how to interpret the coefficients and the assumptions.'],
      ['Fits a model', 'Fits a multiple regression model to a data set.'],
      ['Reduces dimensionality', 'Applies principal component analysis.'],
      ['Analyzes model fit', 'Examines residuals and multicollinearity.'],
      ['Defends the choice of method', 'Justifies the method that fits the data structure.'],
    ],
  },
  YZM250: {
    name: 'Software Architecture',
    description: 'Layered architecture, design patterns and quality attributes.',
    outcomes: [
      ['Recognizes architecture concepts', 'Describes the concepts of component, connector and view.'],
      ['Explains layered architecture', 'Explains the rules for the direction of dependencies.'],
      ['Applies a design pattern', 'Applies a suitable pattern to a given problem.'],
      ['Analyzes quality trade-offs', 'Examines the balance between performance and maintainability.'],
      ['Defends an architecture decision', 'Presents a decision record with its rationale.'],
    ],
  },
  YZD380: {
    name: 'Introduction to Machine Learning',
    description: 'Supervised learning, model evaluation and generalization.',
    outcomes: [
      ['Recognizes types of learning', 'Distinguishes supervised, unsupervised and reinforcement learning.'],
      ['Explains overfitting', 'Explains the bias-variance trade-off.'],
      ['Trains a classifier', 'Fits a logistic regression to a data set.'],
      ['Measures model performance', 'Computes precision, recall and F1.'],
      ['Analyzes model errors', 'Finds error patterns in a confusion matrix.'],
      ['Evaluates model choice', 'Defends the choice of model for the application context.'],
    ],
  },
};
