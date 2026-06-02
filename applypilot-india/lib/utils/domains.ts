// Domain definitions and sample job descriptions for auto-tailoring

export interface Domain {
  id: string;
  name: string;
  icon: string;
  sampleJD: string;
}

export const TOP_5_DOMAINS: Domain[] = [
  {
    id: "software-engineer",
    name: "Software Engineer",
    icon: "💻",
    sampleJD: `Software Engineer

We are looking for a talented Software Engineer to join our growing team. You will be responsible for designing, developing, and maintaining high-quality software applications.

Requirements:
- 3+ years of experience in software development
- Proficiency in JavaScript/TypeScript, React, Node.js
- Experience with RESTful APIs and database design (SQL/NoSQL)
- Knowledge of cloud platforms (AWS/GCP/Azure)
- Strong problem-solving skills and attention to detail
- Experience with version control (Git) and CI/CD pipelines
- Bachelor's degree in Computer Science or related field

Preferred:
- Experience with microservices architecture
- Knowledge of containerization (Docker, Kubernetes)
- Familiarity with agile methodologies
- Experience with testing frameworks (Jest, Cypress)

Responsibilities:
- Design and implement scalable software solutions
- Collaborate with cross-functional teams
- Write clean, maintainable, and well-documented code
- Participate in code reviews and architectural discussions
- Troubleshoot and debug issues in production
- Stay updated with emerging technologies and best practices`,
  },
  {
    id: "data-scientist",
    name: "Data Scientist",
    icon: "📊",
    sampleJD: `Data Scientist

We are seeking a skilled Data Scientist to help us derive insights from complex datasets and build predictive models.

Requirements:
- 2+ years of experience in data science or analytics
- Proficiency in Python, R, or SQL
- Experience with machine learning frameworks (scikit-learn, TensorFlow, PyTorch)
- Strong statistical analysis and data visualization skills
- Experience with data manipulation libraries (Pandas, NumPy)
- Knowledge of database systems and data warehousing
- Master's degree in Data Science, Statistics, Computer Science, or related field

Preferred:
- Experience with big data technologies (Spark, Hadoop)
- Knowledge of deep learning and NLP
- Experience with cloud ML platforms (AWS SageMaker, Google AI Platform)
- Familiarity with A/B testing and experimental design
- Strong communication skills for presenting insights to stakeholders

Responsibilities:
- Analyze large datasets to identify trends and patterns
- Develop and deploy machine learning models
- Create data visualizations and reports
- Collaborate with engineering teams to implement data solutions
- Communicate findings to non-technical stakeholders
- Continuously improve model accuracy and performance`,
  },
  {
    id: "product-manager",
    name: "Product Manager",
    icon: "🚀",
    sampleJD: `Product Manager

We are looking for a driven Product Manager to lead product strategy and execution for our core products.

Requirements:
- 3+ years of product management experience
- Strong understanding of product development lifecycle
- Experience with agile methodologies and sprint planning
- Excellent analytical and problem-solving skills
- Ability to translate customer needs into product requirements
- Experience with product analytics tools (Mixpanel, Amplitude, Google Analytics)
- Strong communication and stakeholder management skills
- Bachelor's degree in Business, Engineering, or related field

Preferred:
- Experience in B2B SaaS or consumer tech
- Knowledge of UX/UI design principles
- Experience with A/B testing and experimentation
- Familiarity with SQL and basic data analysis
- MBA or advanced degree

Responsibilities:
- Define product vision and roadmap
- Gather and prioritize requirements from stakeholders
- Write detailed product specifications and user stories
- Work closely with engineering, design, and marketing teams
- Monitor product performance and user feedback
- Conduct market research and competitive analysis
- Drive product launches and go-to-market strategies`,
  },
  {
    id: "ux-designer",
    name: "UX Designer",
    icon: "🎨",
    sampleJD: `UX Designer

We are seeking a creative UX Designer to create intuitive and engaging user experiences for our digital products.

Requirements:
- 2+ years of UX design experience
- Proficiency in design tools (Figma, Sketch, Adobe XD)
- Strong portfolio demonstrating UX process and outcomes
- Experience with user research and usability testing
- Understanding of information architecture and interaction design
- Knowledge of design systems and component libraries
- Ability to create wireframes, prototypes, and high-fidelity designs
- Bachelor's degree in Design, HCI, or related field

Preferred:
- Experience with motion design and micro-interactions
- Knowledge of accessibility standards (WCAG)
- Familiarity with front-end development basics
- Experience with design thinking workshops
- Strong visual design skills

Responsibilities:
- Conduct user research and analyze user behavior
- Create user journeys, personas, and information architecture
- Design wireframes, prototypes, and high-fidelity mockups
- Collaborate with product managers and engineers
- Conduct usability testing and iterate based on feedback
- Maintain and evolve design systems
- Advocate for user-centered design principles`,
  },
  {
    id: "devops-engineer",
    name: "DevOps Engineer",
    icon: "⚙️",
    sampleJD: `DevOps Engineer

We are looking for a skilled DevOps Engineer to build and maintain our cloud infrastructure and CI/CD pipelines.

Requirements:
- 3+ years of DevOps or infrastructure engineering experience
- Strong experience with cloud platforms (AWS, GCP, or Azure)
- Proficiency in containerization and orchestration (Docker, Kubernetes)
- Experience with infrastructure as code (Terraform, CloudFormation)
- Knowledge of CI/CD tools (Jenkins, GitLab CI, GitHub Actions)
- Scripting skills in Python, Bash, or Go
- Experience with monitoring and logging (Prometheus, Grafana, ELK stack)
- Understanding of networking and security best practices

Preferred:
- Experience with service mesh (Istio, Linkerd)
- Knowledge of configuration management (Ansible, Chef)
- Familiarity with serverless architectures
- Experience with database administration
- Certifications in cloud platforms

Responsibilities:
- Design and implement cloud infrastructure
- Build and maintain CI/CD pipelines
- Automate deployment and scaling processes
- Monitor system performance and availability
- Implement security best practices
- Troubleshoot infrastructure issues
- Collaborate with development teams on deployment strategies`,
  },
];

export function getDomainById(id: string): Domain | undefined {
  return TOP_5_DOMAINS.find(domain => domain.id === id);
}
