// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract FundTrail {
    enum Stage { Funding, AwaitingProof, Voting, Approved, Refundable, Complete }
    struct Milestone {
        string title;
        uint256 budget;
        string proof;
        uint256 voteEnds;
        uint256 yes;
        uint256 no;
        bool paid;
    }
    struct Campaign {
        address owner;
        string title;
        uint256 goal;
        uint256 deadline;
        uint256 reviewWindow;
        uint256 raised;
        uint256 supporters;
        uint256 paid;
        uint256 refunded;
        uint256 active;
        uint256 proofDeadline;
    }

    Campaign[] private campaigns;
    mapping(uint256 => Milestone[]) private milestones;
    mapping(uint256 => mapping(address => uint256)) public contributionOf;
    mapping(uint256 => mapping(address => bool)) public refunded;
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) public voted;
    bool private entered;

    event CampaignCreated(uint256 indexed id, address indexed owner);
    event Funded(uint256 indexed id, address indexed supporter, uint256 amount);
    event ProofSubmitted(uint256 indexed id, uint256 indexed milestone);
    event VoteCast(uint256 indexed id, uint256 indexed milestone, address indexed supporter, bool approve);
    event Released(uint256 indexed id, uint256 indexed milestone, uint256 amount);
    event Refunded(uint256 indexed id, address indexed supporter, uint256 amount);

    modifier nonReentrant() {
        require(!entered, "Reentrant call");
        entered = true;
        _;
        entered = false;
    }

    function createCampaign(
        string calldata title, uint256 goal, uint256 fundingPeriod,
        uint256 reviewWindow, string[] calldata titles, uint256[] calldata budgets
    ) external returns (uint256 id) {
        require(bytes(title).length != 0 && goal > 0, "Campaign details required");
        require(fundingPeriod > 0 && fundingPeriod <= 365 days, "Invalid funding period");
        require(reviewWindow > 0 && reviewWindow <= 90 days, "Invalid review window");
        require(titles.length > 0 && titles.length <= 20 && titles.length == budgets.length, "Invalid milestones");
        id = campaigns.length;
        Campaign storage campaign = campaigns.push();
        campaign.owner = msg.sender;
        campaign.title = title;
        campaign.goal = goal;
        campaign.deadline = block.timestamp + fundingPeriod;
        campaign.reviewWindow = reviewWindow;
        uint256 total;
        for (uint256 i; i < titles.length; ++i) {
            require(bytes(titles[i]).length != 0 && budgets[i] > 0, "Invalid milestone");
            total += budgets[i];
            Milestone storage milestone = milestones[id].push();
            milestone.title = titles[i];
            milestone.budget = budgets[i];
        }
        require(total == goal, "Budgets must equal goal");
        emit CampaignCreated(id, msg.sender);
    }

    function campaignCount() external view returns (uint256) { return campaigns.length; }
    function getCampaign(uint256 id) external view returns (Campaign memory) { return campaigns[id]; }
    function getMilestones(uint256 id) external view returns (Milestone[] memory) { return milestones[id]; }

    function stage(uint256 id) public view returns (Stage) {
        Campaign storage campaign = campaigns[id];
        if (campaign.raised < campaign.goal) {
            return block.timestamp < campaign.deadline ? Stage.Funding : Stage.Refundable;
        }
        if (campaign.active == milestones[id].length) return Stage.Complete;
        Milestone storage milestone = milestones[id][campaign.active];
        if (milestone.voteEnds == 0) {
            return block.timestamp < campaign.proofDeadline ? Stage.AwaitingProof : Stage.Refundable;
        }
        if (block.timestamp < milestone.voteEnds) return Stage.Voting;
        uint256 requiredVotes = campaign.supporters - campaign.supporters / 3;
        return milestone.yes >= requiredVotes ? Stage.Approved : Stage.Refundable;
    }

    function contribute(uint256 id) external payable {
        Campaign storage campaign = campaigns[id];
        require(stage(id) == Stage.Funding && msg.sender != campaign.owner, "Cannot contribute");
        require(msg.value > 0 && msg.value <= campaign.goal - campaign.raised, "Invalid amount");
        if (contributionOf[id][msg.sender] == 0) ++campaign.supporters;
        contributionOf[id][msg.sender] += msg.value;
        campaign.raised += msg.value;
        if (campaign.raised == campaign.goal) campaign.proofDeadline = block.timestamp + campaign.reviewWindow;
        emit Funded(id, msg.sender, msg.value);
    }

    function submitProof(uint256 id, uint256 index, string calldata proof) external {
        Campaign storage campaign = campaigns[id];
        require(msg.sender == campaign.owner && index == campaign.active, "Wrong owner or milestone");
        require(stage(id) == Stage.AwaitingProof && bytes(proof).length > 0 && bytes(proof).length <= 512, "Invalid proof or stage");
        Milestone storage milestone = milestones[id][index];
        milestone.proof = proof;
        milestone.voteEnds = block.timestamp + campaign.reviewWindow;
        emit ProofSubmitted(id, index);
    }

    function vote(uint256 id, uint256 index, bool approve) external {
        require(index == campaigns[id].active && stage(id) == Stage.Voting, "Vote closed");
        require(contributionOf[id][msg.sender] > 0 && !voted[id][index][msg.sender], "Cannot vote");
        voted[id][index][msg.sender] = true;
        Milestone storage milestone = milestones[id][index];
        if (approve) ++milestone.yes;
        else ++milestone.no;
        emit VoteCast(id, index, msg.sender, approve);
    }

    function release(uint256 id, uint256 index) external nonReentrant {
        Campaign storage campaign = campaigns[id];
        require(index == campaign.active && stage(id) == Stage.Approved, "Milestone not approved");
        Milestone storage milestone = milestones[id][index];
        milestone.paid = true;
        campaign.paid += milestone.budget;
        ++campaign.active;
        campaign.proofDeadline = block.timestamp + campaign.reviewWindow;
        (bool success,) = campaign.owner.call{value: milestone.budget}("");
        require(success, "Transfer failed");
        emit Released(id, index, milestone.budget);
    }

    function refundAvailable(uint256 id, address supporter) public view returns (uint256) {
        if (stage(id) != Stage.Refundable || refunded[id][supporter]) return 0;
        Campaign storage campaign = campaigns[id];
        uint256 amount = contributionOf[id][supporter];
        if (campaign.paid == 0 || amount == 0) return amount;
        return amount * (campaign.raised - campaign.paid) / campaign.raised;
    }

    function claimRefund(uint256 id) external nonReentrant {
        uint256 amount = refundAvailable(id, msg.sender);
        require(amount > 0, "No refund available");
        refunded[id][msg.sender] = true;
        campaigns[id].refunded += amount;
        (bool success,) = msg.sender.call{value: amount}("");
        require(success, "Transfer failed");
        emit Refunded(id, msg.sender, amount);
    }
}
